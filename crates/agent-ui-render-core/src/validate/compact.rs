mod content;
mod datasets;
mod views;

use std::collections::BTreeSet;

use serde_json::{Map, Value};

use crate::{
    diagnostic::ValidationReport,
    domain,
    options::Limits,
    wire::{compact, v3},
};

use super::{
    shared::{
        validate_count, validate_dataset_totals, validate_presentation_options,
        validate_string_array, validate_string_length, validate_token, validate_unknown_fields,
    },
    unsafe_content::collect_unsafe_string_paths,
};
use content::{validate_compact_alerts, validate_compact_markdown, validate_compact_metrics};
use datasets::{validate_compact_datasets, validate_dictionaries};
use views::validate_compact_views;

#[derive(Debug, Clone, Default)]
struct CompactContentTotals {
    metrics: usize,
    views: usize,
    alerts: usize,
    markdown_sections: usize,
    markdown_chars: usize,
}

pub(super) fn validate_compact_report(value: &Value, limits: &Limits) -> ValidationReport {
    let mut report = ValidationReport::with_max_findings(limits.max_findings);
    let Some(object) = value.as_object() else {
        report.error("$", "top-level value must be an object");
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

    let mut totals = CompactContentTotals::default();
    add_compact_content_totals(object, &mut totals);
    if version == Some(v3::VERSION) {
        validate_compact_panels(
            object.get("panels"),
            &datasets,
            limits,
            &mut totals,
            &mut report,
        );
        validate_compact_totals(&totals, limits, &mut report);
    }

    let unsafe_paths = collect_unsafe_string_paths(value, report.remaining_error_capacity());
    for path in unsafe_paths {
        report.error(
            path.clone(),
            format!("unsafe UI/code content detected at {path}"),
        );
    }

    warn_for_unpresented_datasets(object, version, &totals, &mut report);
    report
}

fn validate_optional_strings(
    object: &Map<String, Value>,
    path: &str,
    keys: &[&str],
    limits: &Limits,
    report: &mut ValidationReport,
) {
    for key in keys {
        if let Some(item) = object.get(*key) {
            if let Some(text) = item.as_str() {
                validate_string_length(
                    text,
                    &format!("{path}.{key}"),
                    limits.max_string_chars,
                    &format!("field '{key}'"),
                    report,
                );
            } else {
                report.error(
                    format!("{path}.{key}"),
                    format!("field '{key}' must be a string when present"),
                );
            }
        }
    }
}

fn validate_theme_control(
    object: &Map<String, Value>,
    limits: &Limits,
    report: &mut ValidationReport,
) {
    let Some(value) = object.get("themeControl") else {
        return;
    };
    if object.contains_key("theme") {
        report.error(
            "$.themeControl",
            "fields 'theme' and 'themeControl' are mutually exclusive",
        );
    }
    let Some(control) = value.as_object() else {
        report.error("$.themeControl", "field 'themeControl' must be an object");
        return;
    };
    validate_unknown_fields("$.themeControl", control, v3::THEME_CONTROL_KEYS, report);
    for key in v3::THEME_CONTROL_KEYS {
        if !control.contains_key(*key) {
            report.error(
                format!("$.themeControl.{key}"),
                format!("themeControl must include '{key}'"),
            );
        }
    }
    validate_token(
        control,
        "$.themeControl",
        "light",
        domain::THEME_CONTROL_LIGHT_THEMES,
        report,
    );
    validate_token(
        control,
        "$.themeControl",
        "dark",
        domain::THEME_CONTROL_DARK_THEMES,
        report,
    );
    validate_token(
        control,
        "$.themeControl",
        "default",
        domain::THEME_CONTROL_DEFAULTS,
        report,
    );
    for key in v3::THEME_CONTROL_KEYS {
        if let Some(text) = control.get(*key).and_then(Value::as_str) {
            validate_string_length(
                text,
                &format!("$.themeControl.{key}"),
                limits.max_string_chars,
                "theme control value",
                report,
            );
        }
    }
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
    totals: &mut CompactContentTotals,
    report: &mut ValidationReport,
) {
    let Some(value) = value else {
        report.error("$.panels", "version 3 requires field 'panels'");
        return;
    };
    let Some(panels) = value.as_array() else {
        report.error("$.panels", "field 'panels' must be an array");
        return;
    };
    if panels.is_empty() {
        report.error("$.panels", "field 'panels' must contain at least one panel");
    }
    validate_count(
        panels.len(),
        limits.max_panels,
        "$.panels",
        "panels",
        report,
    );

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

fn validate_methodology(
    value: Option<&Value>,
    path: &str,
    limits: &Limits,
    report: &mut ValidationReport,
) {
    let Some(value) = value else {
        return;
    };
    if let Some(text) = value.as_str() {
        validate_string_length(
            text,
            path,
            limits.max_markdown_section_chars,
            "methodology",
            report,
        );
    } else {
        report.error(path, "methodology must be a string when present");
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

fn add_compact_content_totals(object: &Map<String, Value>, totals: &mut CompactContentTotals) {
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

fn array_len(value: Option<&Value>) -> usize {
    value.and_then(Value::as_array).map_or(0, Vec::len)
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

fn add_methodology_chars(value: Option<&Value>, totals: &mut CompactContentTotals) {
    if let Some(text) = value.and_then(Value::as_str) {
        totals.markdown_chars = totals.markdown_chars.saturating_add(text.chars().count());
    }
}

fn validate_compact_totals(
    totals: &CompactContentTotals,
    limits: &Limits,
    report: &mut ValidationReport,
) {
    validate_count(
        totals.metrics,
        limits.max_metrics,
        "$",
        "total metrics",
        report,
    );
    validate_count(totals.views, limits.max_views, "$", "total views", report);
    validate_count(
        totals.alerts,
        limits.max_alerts,
        "$",
        "total alerts",
        report,
    );
    validate_count(
        totals.markdown_sections,
        limits.max_markdown_sections,
        "$",
        "total markdown sections",
        report,
    );
    if totals.markdown_chars > limits.max_total_markdown_chars {
        report.error(
            "$",
            format!(
                "total markdown length {} chars exceeds max {}",
                totals.markdown_chars, limits.max_total_markdown_chars
            ),
        );
    }
}

fn warn_for_unpresented_datasets(
    object: &Map<String, Value>,
    version: Option<u64>,
    totals: &CompactContentTotals,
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
