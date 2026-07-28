mod content;
mod datasets;
mod views;

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value};

use crate::{diagnostic::ValidationReport, domain, options::ValidationOptions, wire::v3};

use super::{
    shared::{
        DatasetInfo, validate_count, validate_dataset_totals, validate_presentation_options,
        validate_string_array, validate_string_length, validate_token, validate_unknown_fields,
    },
    unsafe_content::collect_unsafe_string_paths,
};
use content::{
    validate_normalized_alerts, validate_normalized_markdown, validate_normalized_metrics,
};
use datasets::validate_normalized_dataset;
use views::validate_normalized_views;

const NORMALIZED_TOP_LEVEL_KEYS: &[&str] = &[
    "schema",
    "version",
    "title",
    "summary",
    "theme",
    "density",
    "emphasis",
    "datasets",
    "metrics",
    "insights",
    "markdown",
    "views",
    "alerts",
    "assumptions",
];

const NORMALIZED_TOP_LEVEL_KEYS_V3: &[&str] = &[
    "schema",
    "version",
    "title",
    "summary",
    "theme",
    "themeControl",
    "density",
    "emphasis",
    "datasets",
    "metrics",
    "insights",
    "markdown",
    "views",
    "alerts",
    "assumptions",
    "panels",
];

const NORMALIZED_PANEL_KEYS: &[&str] = &[
    "id",
    "label",
    "title",
    "summary",
    "methodology",
    "metrics",
    "insights",
    "markdown",
    "views",
    "alerts",
    "assumptions",
];

#[derive(Debug, Clone, Default)]
struct NormalizedContentTotals {
    metrics: usize,
    views: usize,
    alerts: usize,
    markdown_sections: usize,
    markdown_chars: usize,
}

#[must_use]
pub(super) fn validate_normalized_report_with_options(
    value: &Value,
    options: &ValidationOptions,
) -> ValidationReport {
    let limits = &options.limits;
    let mut report = ValidationReport::with_max_findings(limits.max_findings);
    let Some(object) = value.as_object() else {
        report.error("$", "top-level value must be an object");
        return report;
    };

    let version = object.get("version").and_then(Value::as_u64);
    let allowed_keys = if version == Some(u64::from(domain::FORMAT_VERSION_V3)) {
        NORMALIZED_TOP_LEVEL_KEYS_V3
    } else {
        NORMALIZED_TOP_LEVEL_KEYS
    };
    validate_unknown_fields("$", object, allowed_keys, &mut report);

    if object.get("schema").and_then(Value::as_str) != Some(domain::NORMALIZED_SCHEMA) {
        report.error(
            "$.schema",
            "field 'schema' must be exactly 'ui.input.normalized'",
        );
    }
    if !matches!(
        version,
        Some(version) if version == u64::from(domain::FORMAT_VERSION)
            || version == u64::from(domain::FORMAT_VERSION_V2)
            || version == u64::from(domain::FORMAT_VERSION_V3)
    ) {
        report.error("$.version", "field 'version' must be exactly 1, 2, or 3");
    }

    validate_optional_strings(object, "$", &["title", "summary"], limits, &mut report);
    validate_presentation_options(object, "$", &mut report);
    if version == Some(u64::from(domain::FORMAT_VERSION_V3)) {
        validate_theme_control(object, limits, &mut report);
    }

    let datasets_info = validate_datasets(object.get("datasets"), limits, &mut report);
    validate_dataset_totals(datasets_info.values(), "$.datasets", limits, &mut report);

    validate_normalized_content(
        object,
        "$",
        version.unwrap_or(u64::from(domain::FORMAT_VERSION)),
        &datasets_info,
        limits,
        &mut report,
    );

    let mut totals = NormalizedContentTotals::default();
    add_normalized_content_totals(object, &mut totals);
    if version == Some(u64::from(domain::FORMAT_VERSION_V3)) {
        validate_normalized_panels(
            object.get("panels"),
            &datasets_info,
            limits,
            &mut totals,
            &mut report,
        );
        validate_normalized_totals(&totals, limits, &mut report);
    }

    let unsafe_paths = collect_unsafe_string_paths(value, report.remaining_error_capacity());
    for path in unsafe_paths {
        report.error(
            path.clone(),
            format!("unsafe UI/code content detected at {path}"),
        );
    }

    report
}

fn validate_optional_strings(
    object: &Map<String, Value>,
    path: &str,
    keys: &[&str],
    limits: &crate::options::Limits,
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
    limits: &crate::options::Limits,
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

fn validate_datasets(
    value: Option<&Value>,
    limits: &crate::options::Limits,
    report: &mut ValidationReport,
) -> BTreeMap<String, DatasetInfo> {
    let mut datasets_info = BTreeMap::new();
    let datasets = match value {
        None | Some(Value::Null) => None,
        Some(Value::Object(map)) => Some(map),
        Some(_) => {
            report.error(
                "$.datasets",
                "field 'datasets' must be an object when present",
            );
            None
        }
    };
    if let Some(datasets) = datasets {
        validate_count(
            datasets.len(),
            limits.max_datasets,
            "$.datasets",
            "datasets",
            report,
        );
        for (dataset_id, dataset) in datasets.iter().take(limits.max_datasets) {
            let path = format!("$.datasets.{dataset_id}");
            if let Some(info) =
                validate_normalized_dataset(dataset_id, dataset, &path, limits, report)
            {
                datasets_info.insert(dataset_id.clone(), info);
            }
        }
    }
    datasets_info
}

fn validate_normalized_content(
    object: &Map<String, Value>,
    path: &str,
    version: u64,
    datasets: &BTreeMap<String, DatasetInfo>,
    limits: &crate::options::Limits,
    report: &mut ValidationReport,
) {
    validate_normalized_metrics(
        object.get("metrics"),
        &format!("{path}.metrics"),
        limits,
        report,
    );
    validate_string_array(
        object.get("insights"),
        &format!("{path}.insights"),
        "field 'insights'",
        limits,
        report,
    );
    validate_normalized_markdown(
        object.get("markdown"),
        &format!("{path}.markdown"),
        limits,
        report,
    );
    validate_string_array(
        object.get("assumptions"),
        &format!("{path}.assumptions"),
        "field 'assumptions'",
        limits,
        report,
    );
    validate_normalized_views(
        object.get("views"),
        &format!("{path}.views"),
        version,
        datasets,
        limits,
        report,
    );
    validate_normalized_alerts(
        object.get("alerts"),
        &format!("{path}.alerts"),
        limits,
        report,
    );
}

fn validate_normalized_panels(
    value: Option<&Value>,
    datasets: &BTreeMap<String, DatasetInfo>,
    limits: &crate::options::Limits,
    totals: &mut NormalizedContentTotals,
    report: &mut ValidationReport,
) {
    let Some(value) = value else {
        report.error("$.panels", "normalized version 3 requires field 'panels'");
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
        let path = format!("$.panels[{index}]");
        let Some(object) = panel.as_object() else {
            report.error(path, "panel must be an object");
            continue;
        };
        validate_unknown_fields(&path, object, NORMALIZED_PANEL_KEYS, report);
        validate_normalized_panel_identity(object, &path, limits, &mut ids, &mut labels, report);
        validate_optional_strings(object, &path, &["title", "summary"], limits, report);
        validate_methodology(
            object.get("methodology"),
            &format!("{path}.methodology"),
            limits,
            report,
        );
        if !normalized_panel_has_content(object) {
            report.error(path.clone(), "panel must include non-empty report content");
        }
        validate_normalized_content(
            object,
            &path,
            u64::from(domain::FORMAT_VERSION_V3),
            datasets,
            limits,
            report,
        );
        add_normalized_content_totals(object, totals);
        add_methodology_chars(object.get("methodology"), totals);
    }
}

fn validate_normalized_panel_identity(
    object: &Map<String, Value>,
    path: &str,
    limits: &crate::options::Limits,
    ids: &mut BTreeSet<String>,
    labels: &mut BTreeSet<String>,
    report: &mut ValidationReport,
) {
    if let Some(id) = object.get("id").and_then(Value::as_str) {
        validate_string_length(
            id,
            &format!("{path}.id"),
            limits.max_string_chars,
            "panel id",
            report,
        );
        if !v3::is_panel_id(id) {
            report.error(
                format!("{path}.id"),
                "panel id must be a safe lower-kebab-case slug",
            );
        } else if !ids.insert(id.to_owned()) {
            report.error(format!("{path}.id"), format!("duplicate panel id '{id}'"));
        }
    } else {
        report.error(format!("{path}.id"), "panel id must be a string");
    }

    if let Some(label) = object.get("label").and_then(Value::as_str) {
        validate_string_length(
            label,
            &format!("{path}.label"),
            limits.max_string_chars,
            "panel label",
            report,
        );
        let trimmed = label.trim();
        if trimmed.is_empty() {
            report.error(
                format!("{path}.label"),
                "panel label must not be empty or whitespace",
            );
        } else if !labels.insert(trimmed.to_owned()) {
            report.warning(
                format!("{path}.label"),
                format!("duplicate panel label '{trimmed}'"),
            );
        }
    } else {
        report.error(format!("{path}.label"), "panel label must be a string");
    }
}

fn validate_methodology(
    value: Option<&Value>,
    path: &str,
    limits: &crate::options::Limits,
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

fn normalized_panel_has_content(object: &Map<String, Value>) -> bool {
    ["summary", "methodology"].iter().any(|key| {
        object
            .get(*key)
            .and_then(Value::as_str)
            .is_some_and(|text| !text.trim().is_empty())
    }) || [
        "alerts",
        "metrics",
        "insights",
        "markdown",
        "views",
        "assumptions",
    ]
    .iter()
    .any(|key| {
        object
            .get(*key)
            .and_then(Value::as_array)
            .is_some_and(|items| !items.is_empty())
    })
}

fn add_normalized_content_totals(
    object: &Map<String, Value>,
    totals: &mut NormalizedContentTotals,
) {
    totals.metrics = totals
        .metrics
        .saturating_add(array_len(object.get("metrics")));
    totals.views = totals.views.saturating_add(array_len(object.get("views")));
    totals.alerts = totals
        .alerts
        .saturating_add(array_len(object.get("alerts")));
    totals.markdown_sections = totals
        .markdown_sections
        .saturating_add(array_len(object.get("markdown")));
    totals.markdown_chars = totals
        .markdown_chars
        .saturating_add(normalized_markdown_chars(object.get("markdown")));
    totals.markdown_chars = totals
        .markdown_chars
        .saturating_add(normalized_view_methodology_chars(object.get("views")));
}

fn array_len(value: Option<&Value>) -> usize {
    value.and_then(Value::as_array).map_or(0, Vec::len)
}

fn normalized_markdown_chars(value: Option<&Value>) -> usize {
    value
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
        .filter_map(|section| section.get("content"))
        .filter_map(Value::as_str)
        .fold(0usize, |total, text| {
            total.saturating_add(text.chars().count())
        })
}

fn normalized_view_methodology_chars(value: Option<&Value>) -> usize {
    value
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_object)
        .filter_map(|view| view.get("methodology"))
        .filter_map(Value::as_str)
        .fold(0usize, |total, text| {
            total.saturating_add(text.chars().count())
        })
}

fn add_methodology_chars(value: Option<&Value>, totals: &mut NormalizedContentTotals) {
    if let Some(text) = value.and_then(Value::as_str) {
        totals.markdown_chars = totals.markdown_chars.saturating_add(text.chars().count());
    }
}

fn validate_normalized_totals(
    totals: &NormalizedContentTotals,
    limits: &crate::options::Limits,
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
