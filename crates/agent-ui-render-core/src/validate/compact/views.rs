use std::collections::BTreeSet;

use serde_json::Value;

use crate::{
    diagnostic::ValidationReport,
    options::Limits,
    wire::{compact, v3},
};

use super::super::shared::{
    DatasetInfo, distinct_category_count, is_numeric_compact, validate_count,
    validate_string_length,
};

pub(super) fn validate_compact_views(
    value: Option<&Value>,
    path: &str,
    version: u64,
    datasets: &[DatasetInfo],
    limits: &Limits,
    report: &mut ValidationReport,
) {
    let Some(value) = value else {
        return;
    };
    let Some(views) = value.as_array() else {
        report.error(path, "field 'v' must be an array when present");
        return;
    };
    validate_count(views.len(), limits.max_views, path, "views", report);
    for (index, view) in views.iter().enumerate() {
        let view_path = format!("{path}[{index}]");
        let code = view
            .as_array()
            .and_then(|tuple| tuple.first())
            .and_then(Value::as_str);

        if version == v3::VERSION {
            validate_compact_v3_view(view, &view_path, index, code, datasets, limits, report);
        } else if version == crate::wire::v2::VERSION
            && code.is_some_and(|item| !compact::is_view_code(item))
        {
            validate_compact_v2_view(view, &view_path, index, datasets, report);
        } else {
            validate_compact_view(view, &view_path, index, datasets, limits, report);
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn validate_compact_v3_view(
    view: &Value,
    path: &str,
    index: usize,
    code: Option<&str>,
    datasets: &[DatasetInfo],
    limits: &Limits,
    report: &mut ValidationReport,
) {
    let (planner_view, presentation, has_options) = match v3::split_view_presentation(view) {
        Ok(parts) => parts,
        Err(error) => {
            let error_path = if error.key.is_empty() {
                path.to_owned()
            } else {
                view_option_path(view, path, error.key)
            };
            report.error(error_path, error.message);
            return;
        }
    };
    if let Some(title) = &presentation.title {
        validate_string_length(
            title,
            &view_option_path(view, path, "t"),
            limits.max_string_chars,
            "view title",
            report,
        );
    }
    if let Some(methodology) = &presentation.methodology {
        validate_string_length(
            methodology,
            &view_option_path(view, path, "info"),
            limits.max_markdown_section_chars,
            "view methodology",
            report,
        );
    }

    if code.is_some_and(compact::is_view_code) {
        if has_options {
            validate_legacy_options(view, path, report);
        }
        let mut core_view = planner_view;
        if has_options && let Some(tuple) = core_view.as_array_mut() {
            tuple.pop();
        }
        validate_compact_view(&core_view, path, index, datasets, limits, report);
    } else {
        validate_compact_v2_view(&planner_view, path, index, datasets, report);
    }
}

fn validate_legacy_options(view: &Value, path: &str, report: &mut ValidationReport) {
    let Some(tuple) = view.as_array() else {
        return;
    };
    let Some(options) = tuple.last().and_then(Value::as_object) else {
        return;
    };
    let options_path = format!("{path}[{}]", tuple.len().saturating_sub(1));
    for key in options.keys() {
        if !v3::VIEW_PRESENTATION_KEYS.contains(&key.as_str()) {
            report.error(
                format!("{options_path}.{key}"),
                format!("unsupported legacy view option '{key}'"),
            );
        }
    }
}

fn view_option_path(view: &Value, path: &str, key: &str) -> String {
    let option_index = view
        .as_array()
        .map_or(0, |tuple| tuple.len().saturating_sub(1));
    format!("{path}[{option_index}].{key}")
}

fn validate_compact_v2_view(
    view: &Value,
    path: &str,
    index: usize,
    datasets: &[DatasetInfo],
    report: &mut ValidationReport,
) {
    let metas = datasets
        .iter()
        .enumerate()
        .map(|(dataset_index, dataset)| crate::wire::v2::DatasetMeta {
            id: format!("dataset_{dataset_index}"),
            columns: dataset
                .columns
                .iter()
                .map(|column| crate::wire::v2::ColumnMeta {
                    key: column.key.clone(),
                    type_code: column.type_code.clone(),
                })
                .collect(),
            materialized: dataset.materialized,
        })
        .collect::<Vec<_>>();
    if let Err(message) = crate::wire::v2::normalize_view(view, index, &metas) {
        report.error(path, message);
    }
}

fn validate_compact_view(
    view: &Value,
    path: &str,
    index: usize,
    datasets: &[DatasetInfo],
    limits: &Limits,
    report: &mut ValidationReport,
) {
    let Some(tuple) = view.as_array() else {
        report.error(path, "view must be a tuple array");
        return;
    };
    let Some(code) = tuple.first().and_then(Value::as_str) else {
        report.error(format!("{path}[0]"), "view code must be a string");
        return;
    };
    validate_string_length(
        code,
        &format!("{path}[0]"),
        limits.max_string_chars,
        "view code",
        report,
    );
    if !compact::is_view_code(code) {
        report.error(
            format!("{path}[0]"),
            format!("unsupported view code '{code}'"),
        );
        return;
    }
    let Some(data_index) = tuple
        .get(1)
        .and_then(Value::as_u64)
        .map(|item| item as usize)
    else {
        report.error(
            format!("{path}[1]"),
            "view dataset reference must be a non-negative integer",
        );
        return;
    };
    let Some(dataset) = datasets.get(data_index) else {
        report.error(
            format!("{path}[1]"),
            format!("view references missing dataset index {data_index}"),
        );
        return;
    };

    if code == compact::VIEW_CODE_OVERVIEW {
        if tuple.len() != 2 {
            report.error(path, "overview view tuple must have exactly 2 entries");
        }
        return;
    }
    if code == compact::VIEW_CODE_RECORDS {
        if !(2..=3).contains(&tuple.len()) {
            report.error(
                path,
                "records view tuple must be [\"r\", data] or [\"r\", data, columns]",
            );
            return;
        }
        if let Some(columns) = tuple.get(2) {
            if !dataset.materialized {
                report.error(
                    format!("{path}[2]"),
                    "records view column projection requires materialized dataset columns",
                );
                return;
            }
            validate_compact_record_columns(columns, &format!("{path}[2]"), dataset, report);
        }
        return;
    }
    if code == compact::VIEW_CODE_DISTRIBUTION {
        if !(3..=4).contains(&tuple.len()) {
            report.error(path, "distribution view tuple must have 3 or 4 entries");
        }
    } else if tuple.len() != 4 {
        report.error(path, "chart view tuple must have exactly 4 entries");
    }
    if !dataset.materialized {
        return;
    }

    let x_index = tuple
        .get(2)
        .and_then(Value::as_u64)
        .map(|item| item as usize);
    let Some(x_index) = x_index else {
        report.error(
            format!("{path}[2]"),
            "view column index must be a non-negative integer",
        );
        return;
    };
    if x_index >= dataset.columns.len() {
        report.error(
            format!("{path}[2]"),
            format!("view column index {x_index} is out of range"),
        );
        return;
    }

    let measure_indexes = tuple.get(3).and_then(Value::as_array);
    if compact::is_measure_view_code(code) && measure_indexes.is_none_or(Vec::is_empty) {
        report.error(
            format!("{path}[3]"),
            "view requires at least one measure index",
        );
        return;
    }

    if code == compact::VIEW_CODE_RELATIONSHIP && !is_numeric_compact(&dataset.columns[x_index]) {
        report.error(
            format!("{path}[2]"),
            "relationship x column must be numeric-compatible",
        );
    }

    if let Some(measures) = measure_indexes {
        for (measure_pos, measure) in measures.iter().enumerate() {
            let measure_path = format!("{path}[3][{measure_pos}]");
            let Some(measure_index) = measure.as_u64().map(|item| item as usize) else {
                report.error(measure_path, "measure index must be a non-negative integer");
                continue;
            };
            if measure_index >= dataset.columns.len() {
                report.error(
                    measure_path,
                    format!("measure index {measure_index} is out of range"),
                );
                continue;
            }
            if !is_numeric_compact(&dataset.columns[measure_index]) {
                report.error(
                    measure_path.clone(),
                    "chart measure column must be numeric-compatible",
                );
            }
            if code == compact::VIEW_CODE_RELATIONSHIP && measure_index == x_index {
                report.error(
                    measure_path,
                    "relationship measure column must be distinct from x column",
                );
            }
        }
    }

    if code == compact::VIEW_CODE_COMPOSITION && distinct_category_count(dataset, x_index) > 5 {
        report.warning(
            path,
            format!(
                "view {index} composition has {} categories; renderer will fall back from pie to bar",
                distinct_category_count(dataset, x_index)
            ),
        );
    }
}

fn validate_compact_record_columns(
    value: &Value,
    path: &str,
    dataset: &DatasetInfo,
    report: &mut ValidationReport,
) {
    let Some(columns) = value.as_array() else {
        report.error(path, "records view columns must be an array");
        return;
    };
    if columns.is_empty() {
        report.error(path, "records view columns must not be empty");
    }

    let mut seen = BTreeSet::new();
    for (column_pos, column) in columns.iter().enumerate() {
        let column_path = format!("{path}[{column_pos}]");
        let Some(column_index) = column.as_u64().map(|item| item as usize) else {
            report.error(column_path, "column index must be a non-negative integer");
            continue;
        };
        if column_index >= dataset.columns.len() {
            report.error(
                column_path,
                format!("column index {column_index} is out of range"),
            );
            continue;
        }
        if !seen.insert(column_index) {
            report.error(
                column_path,
                format!("duplicate column index {column_index}"),
            );
        }
    }
}
