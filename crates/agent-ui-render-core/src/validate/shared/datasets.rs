use std::collections::{BTreeMap, BTreeSet};

use serde_json::Value;

use crate::{diagnostic::ValidationReport, domain, options::Limits, wire::compact};

use super::{
    general::{is_primitive, validate_count, validate_string_length},
    types::{ColumnInfo, DatasetInfo, ValidatedRows},
};

pub(in crate::validate) fn validate_row_major(
    value: &Value,
    path: &str,
    column_count: usize,
    limits: &Limits,
    report: &mut ValidationReport,
) -> ValidatedRows {
    let Some(rows) = value.as_array() else {
        report.error(path, "row data must be an array of row arrays");
        return ValidatedRows::default();
    };
    let row_count = rows.len();
    validate_count(row_count, limits.max_rows_per_dataset, path, "rows", report);
    let cell_count = rows
        .iter()
        .filter_map(Value::as_array)
        .fold(0usize, |total, row| total.saturating_add(row.len()));
    validate_count(
        cell_count,
        limits.max_cells_per_dataset,
        path,
        "cells",
        report,
    );

    let mut result = Vec::new();
    let mut inspected_cells = 0usize;
    for (row_index, row) in rows.iter().take(limits.max_rows_per_dataset).enumerate() {
        let row_path = format!("{path}[{row_index}]");
        let Some(cells) = row.as_array() else {
            report.error(row_path, "dataset row must be an array");
            continue;
        };
        if cells.len() != column_count {
            report.error(
                row_path.clone(),
                format!(
                    "row length {} must equal column count {column_count}",
                    cells.len()
                ),
            );
        }
        let remaining_cells = limits.max_cells_per_dataset.saturating_sub(inspected_cells);
        for (cell_index, cell) in cells.iter().take(remaining_cells).enumerate() {
            let cell_path = format!("{row_path}[{cell_index}]");
            if !is_primitive(cell) {
                report.error(
                    cell_path,
                    "row cells must be string, number, boolean, or null",
                );
            } else if let Some(text) = cell.as_str() {
                validate_string_length(
                    text,
                    &cell_path,
                    limits.max_string_chars,
                    "row cell",
                    report,
                );
            }
        }
        let retained_cells = remaining_cells.min(cells.len()).min(column_count);
        inspected_cells = inspected_cells.saturating_add(remaining_cells.min(cells.len()));
        result.push(cells.iter().take(retained_cells).cloned().collect());
    }
    ValidatedRows {
        rows: result,
        row_count,
        cell_count,
    }
}

pub(in crate::validate) fn validate_dataset_totals<'a>(
    datasets: impl IntoIterator<Item = &'a DatasetInfo>,
    path: &str,
    limits: &Limits,
    report: &mut ValidationReport,
) {
    let (rows, cells) = datasets
        .into_iter()
        .fold((0usize, 0usize), |totals, dataset| {
            (
                totals.0.saturating_add(dataset.row_count),
                totals.1.saturating_add(dataset.cell_count),
            )
        });
    validate_count(rows, limits.max_total_rows, path, "total rows", report);
    validate_count(cells, limits.max_total_cells, path, "total cells", report);
}

pub(in crate::validate) fn is_type_code(
    value: &str,
    dictionaries: &BTreeMap<String, Vec<String>>,
) -> bool {
    if compact::is_base_or_dict_type_code(value) {
        if let Some(dict_id) = value.strip_prefix(compact::TYPE_CODE_DICT_PREFIX) {
            return dictionaries.contains_key(dict_id);
        }
        return true;
    }
    false
}

pub(in crate::validate) fn is_base_or_dict_type_code(value: &str) -> bool {
    compact::is_base_or_dict_type_code(value)
}

pub(in crate::validate) fn is_numeric_compact(column: &ColumnInfo) -> bool {
    matches!(
        column.type_code.as_str(),
        compact::TYPE_CODE_NUMBER | compact::TYPE_CODE_CURRENCY | compact::TYPE_CODE_PERCENT
    )
}

pub(in crate::validate) fn is_numeric_normalized(column: &ColumnInfo) -> bool {
    matches!(
        column.type_code.as_str(),
        domain::COLUMN_TYPE_NUMBER | domain::COLUMN_TYPE_CURRENCY | domain::COLUMN_TYPE_PERCENT
    )
}

pub(in crate::validate) fn is_normalized_column_type(value: &str) -> bool {
    domain::COLUMN_TYPES.contains(&value)
}

pub(in crate::validate) fn distinct_category_count(dataset: &DatasetInfo, x_index: usize) -> usize {
    dataset
        .rows
        .iter()
        .map(|row| row.get(x_index).map_or("null".to_owned(), Value::to_string))
        .collect::<BTreeSet<_>>()
        .len()
}
