mod content;
mod datasets;
mod views;

use std::collections::{BTreeMap, BTreeSet};

use serde_json::{Map, Value};

use crate::{diagnostic::ValidationReport, domain, options::ValidationOptions, wire::v3};

use super::shared::{
    ContentTotals, DatasetInfo, add_methodology_chars, add_unsafe_content_errors, array_len,
    validate_content_totals, validate_count, validate_dataset_totals, validate_methodology,
    validate_optional_strings, validate_panels_array, validate_presentation_options,
    validate_string_array, validate_string_length, validate_theme_control,
    validate_top_level_object, validate_unknown_fields,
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

#[must_use]
pub(super) fn validate_normalized_report_with_options(
    value: &Value,
    options: &ValidationOptions,
) -> ValidationReport {
    let limits = &options.limits;
    let mut report = ValidationReport::with_max_findings(limits.max_findings);
    let Some(object) = validate_top_level_object(value, &mut report) else {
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

    let mut totals = ContentTotals::default();
    add_normalized_content_totals(object, &mut totals);
    if version == Some(u64::from(domain::FORMAT_VERSION_V3)) {
        validate_normalized_panels(
            object.get("panels"),
            &datasets_info,
            limits,
            &mut totals,
            &mut report,
        );
        validate_content_totals(&totals, limits, &mut report);
    }

    add_unsafe_content_errors(value, &mut report);

    report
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
    totals: &mut ContentTotals,
    report: &mut ValidationReport,
) {
    let Some(panels) = validate_panels_array(
        value,
        "normalized version 3 requires field 'panels'",
        limits,
        report,
    ) else {
        return;
    };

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

fn add_normalized_content_totals(object: &Map<String, Value>, totals: &mut ContentTotals) {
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
