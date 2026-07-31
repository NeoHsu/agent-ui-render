mod content;
mod datasets;
mod views;

use std::collections::BTreeSet;

use serde_json::{Map, Value};

use crate::{
    diagnostic::ValidationReport,
    options::Limits,
    wire::{compact, v3},
};

use super::shared::{
    ContentTotals, add_methodology_chars, add_unsafe_content_errors, array_len,
    validate_content_totals, validate_dataset_totals, validate_methodology,
    validate_optional_strings, validate_panels_array, validate_presentation_options,
    validate_string_array, validate_string_length, validate_theme_control,
    validate_top_level_object, validate_unknown_fields,
};
use content::{validate_compact_alerts, validate_compact_markdown, validate_compact_metrics};
use datasets::{validate_compact_datasets, validate_dictionaries};
use views::validate_compact_views;

pub(super) fn validate_compact_report(value: &Value, limits: &Limits) -> ValidationReport {
    let mut report = ValidationReport::with_max_findings(limits.max_findings);
    let Some(object) = validate_top_level_object(value, &mut report) else {
        return report;
    };

    let version = object.get("version").and_then(Value::as_u64);
    let allowed_keys = if version == Some(v3::VERSION) {
        v3::TOP_LEVEL_KEYS
    } else {
        compact::TOP_LEVEL_KEYS
    };
    validate_unknown_fields("$", object, allowed_keys, &mut report);

    if !matches!(
        version,
        Some(compact::VERSION | crate::wire::v2::VERSION | v3::VERSION)
    ) {
        report.error("$.version", "field 'version' must be exactly 1, 2, or 3");
    }

    validate_optional_strings(object, "$", &["t", "s"], limits, &mut report);
    validate_presentation_options(object, "$", &mut report);
    if version == Some(v3::VERSION) {
        validate_theme_control(object, limits, &mut report);
    }

    let dictionaries = validate_dictionaries(object.get("dict"), limits, &mut report);
    let datasets = validate_compact_datasets(object.get("d"), &dictionaries, limits, &mut report);
    validate_dataset_totals(datasets.iter(), "$.d", limits, &mut report);

    validate_compact_content(
        object,
        "$",
        version.unwrap_or(compact::VERSION),
        &datasets,
        limits,
        &mut report,
    );

    let mut totals = ContentTotals::default();
    add_compact_content_totals(object, &mut totals);
    if version == Some(v3::VERSION) {
        validate_compact_panels(
            object.get("panels"),
            &datasets,
            limits,
            &mut totals,
            &mut report,
        );
        validate_content_totals(&totals, limits, &mut report);
    }

    add_unsafe_content_errors(value, &mut report);

    warn_for_unpresented_datasets(object, version, &totals, &mut report);
    report
}

fn validate_compact_content(
    object: &Map<String, Value>,
    path: &str,
    version: u64,
    datasets: &[super::shared::DatasetInfo],
    limits: &Limits,
    report: &mut ValidationReport,
) {
    validate_compact_metrics(object.get("m"), &format!("{path}.m"), limits, report);
    validate_string_array(
        object.get("i"),
        &format!("{path}.i"),
        "field 'i'",
        limits,
        report,
    );
    validate_string_array(
        object.get("as"),
        &format!("{path}.as"),
        "field 'as'",
        limits,
        report,
    );
    validate_compact_views(
        object.get("v"),
        &format!("{path}.v"),
        version,
        datasets,
        limits,
        report,
    );
    validate_compact_alerts(object.get("a"), &format!("{path}.a"), limits, report);
    validate_compact_markdown(object.get("md"), &format!("{path}.md"), limits, report);
}

fn validate_compact_panels(
    value: Option<&Value>,
    datasets: &[super::shared::DatasetInfo],
    limits: &Limits,
    totals: &mut ContentTotals,
    report: &mut ValidationReport,
) {
    let Some(panels) =
        validate_panels_array(value, "version 3 requires field 'panels'", limits, report)
    else {
        return;
    };

    let mut ids = BTreeSet::new();
    let mut labels = BTreeSet::new();
    for (index, panel) in panels.iter().enumerate() {
        let panel_path = format!("$.panels[{index}]");
        let Some(tuple) = panel.as_array() else {
            report.error(panel_path, "panel must be a tuple array");
            continue;
        };
        if tuple.len() != 3 {
            report.error(
                panel_path.clone(),
                "panel tuple must have exactly 3 entries",
            );
        }
        validate_panel_identity(tuple, &panel_path, limits, &mut ids, &mut labels, report);
        let content_path = format!("{panel_path}[2]");
        let Some(content) = tuple.get(2).and_then(Value::as_object) else {
            report.error(content_path, "panel content must be an object");
            continue;
        };
        validate_unknown_fields(&content_path, content, v3::PANEL_CONTENT_KEYS, report);
        validate_optional_strings(content, &content_path, &["t", "s"], limits, report);
        validate_methodology(
            content.get("info"),
            &format!("{content_path}.info"),
            limits,
            report,
        );
        if !compact_panel_has_content(content) {
            report.error(
                content_path.clone(),
                "panel content must include non-empty report content",
            );
        }
        validate_compact_content(
            content,
            &content_path,
            v3::VERSION,
            datasets,
            limits,
            report,
        );
        add_compact_content_totals(content, totals);
        add_methodology_chars(content.get("info"), totals);
    }
}

fn validate_panel_identity(
    tuple: &[Value],
    path: &str,
    limits: &Limits,
    ids: &mut BTreeSet<String>,
    labels: &mut BTreeSet<String>,
    report: &mut ValidationReport,
) {
    if let Some(id) = tuple.first().and_then(Value::as_str) {
        validate_string_length(
            id,
            &format!("{path}[0]"),
            limits.max_string_chars,
            "panel id",
            report,
        );
        if !v3::is_panel_id(id) {
            report.error(
                format!("{path}[0]"),
                "panel id must be a safe lower-kebab-case slug",
            );
        } else if !ids.insert(id.to_owned()) {
            report.error(format!("{path}[0]"), format!("duplicate panel id '{id}'"));
        }
    } else {
        report.error(format!("{path}[0]"), "panel id must be a string");
    }

    if let Some(label) = tuple.get(1).and_then(Value::as_str) {
        validate_string_length(
            label,
            &format!("{path}[1]"),
            limits.max_string_chars,
            "panel label",
            report,
        );
        let trimmed = label.trim();
        if trimmed.is_empty() {
            report.error(
                format!("{path}[1]"),
                "panel label must not be empty or whitespace",
            );
        } else if !labels.insert(trimmed.to_owned()) {
            report.warning(
                format!("{path}[1]"),
                format!("duplicate panel label '{trimmed}'"),
            );
        }
    } else {
        report.error(format!("{path}[1]"), "panel label must be a string");
    }
}

fn compact_panel_has_content(content: &Map<String, Value>) -> bool {
    ["s", "info"].iter().any(|key| {
        content
            .get(*key)
            .and_then(Value::as_str)
            .is_some_and(|text| !text.trim().is_empty())
    }) || ["a", "m", "i", "md", "v", "as"].iter().any(|key| {
        content
            .get(*key)
            .and_then(Value::as_array)
            .is_some_and(|items| !items.is_empty())
    })
}

fn add_compact_content_totals(object: &Map<String, Value>, totals: &mut ContentTotals) {
    totals.metrics = totals.metrics.saturating_add(array_len(object.get("m")));
    totals.views = totals.views.saturating_add(array_len(object.get("v")));
    totals.alerts = totals.alerts.saturating_add(array_len(object.get("a")));
    totals.markdown_sections = totals
        .markdown_sections
        .saturating_add(array_len(object.get("md")));
    totals.markdown_chars = totals
        .markdown_chars
        .saturating_add(compact_markdown_chars(object.get("md")));
    totals.markdown_chars = totals
        .markdown_chars
        .saturating_add(view_methodology_chars(object.get("v")));
}

fn compact_markdown_chars(value: Option<&Value>) -> usize {
    value
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_array)
        .filter_map(|tuple| {
            if tuple.len() == 1 {
                tuple.first()
            } else {
                tuple.get(1)
            }
        })
        .filter_map(Value::as_str)
        .fold(0usize, |total, text| {
            total.saturating_add(text.chars().count())
        })
}

fn view_methodology_chars(value: Option<&Value>) -> usize {
    value
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_array)
        .filter_map(|tuple| tuple.last())
        .filter_map(Value::as_object)
        .filter_map(|options| options.get("info"))
        .filter_map(Value::as_str)
        .fold(0usize, |total, text| {
            total.saturating_add(text.chars().count())
        })
}

fn warn_for_unpresented_datasets(
    object: &Map<String, Value>,
    version: Option<u64>,
    totals: &ContentTotals,
    report: &mut ValidationReport,
) {
    let has_datasets = object
        .get("d")
        .and_then(Value::as_array)
        .is_some_and(|items| !items.is_empty());
    let has_summary = object.get("s").is_some()
        || (version == Some(v3::VERSION)
            && object
                .get("panels")
                .and_then(Value::as_array)
                .into_iter()
                .flatten()
                .filter_map(Value::as_array)
                .filter_map(|panel| panel.get(2))
                .filter_map(Value::as_object)
                .any(|content| content.get("s").is_some()));
    if has_datasets
        && totals.views == 0
        && totals.metrics == 0
        && totals.markdown_sections == 0
        && !has_summary
    {
        report.warning(
            "$",
            "compact payload has datasets but no views, metrics, markdown, or summary; renderer will likely fall back to a table",
        );
    }
}
