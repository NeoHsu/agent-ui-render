use serde_json::Value;

use crate::{diagnostic::ValidationReport, options::Limits};

use super::{
    general::{is_primitive, validate_count, validate_optional_array, validate_string_length},
    types::ContentTotals,
};

pub(in crate::validate) fn validate_methodology(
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

pub(in crate::validate) fn array_len(value: Option<&Value>) -> usize {
    value.and_then(Value::as_array).map_or(0, Vec::len)
}

pub(in crate::validate) fn add_methodology_chars(
    value: Option<&Value>,
    totals: &mut ContentTotals,
) {
    if let Some(text) = value.and_then(Value::as_str) {
        totals.markdown_chars = totals.markdown_chars.saturating_add(text.chars().count());
    }
}

pub(in crate::validate) fn validate_content_totals(
    totals: &ContentTotals,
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
    validate_total_markdown_chars(totals.markdown_chars, "$", limits, report);
}

pub(in crate::validate) fn validate_total_markdown_chars(
    total: usize,
    path: &str,
    limits: &Limits,
    report: &mut ValidationReport,
) {
    if total > limits.max_total_markdown_chars {
        report.error(
            path,
            format!(
                "total markdown length {total} chars exceeds max {}",
                limits.max_total_markdown_chars
            ),
        );
    }
}

pub(in crate::validate) fn validate_metric_value(
    value: Option<&Value>,
    path: &str,
    limits: &Limits,
    report: &mut ValidationReport,
) {
    if let Some(value) = value {
        if !is_primitive(value) {
            report.error(
                path,
                "metric value must be string, number, boolean, or null",
            );
        } else if let Some(text) = value.as_str() {
            validate_string_length(text, path, limits.max_string_chars, "metric value", report);
        }
    } else {
        report.error(
            path,
            "metric value must be string, number, boolean, or null",
        );
    }
}

pub(in crate::validate) fn validate_markdown_sections<'a>(
    value: Option<&'a Value>,
    path: &str,
    type_error: &str,
    limits: &Limits,
    report: &mut ValidationReport,
) -> Option<&'a [Value]> {
    validate_optional_array(
        value,
        path,
        type_error,
        limits.max_markdown_sections,
        "markdown sections",
        report,
    )
}
