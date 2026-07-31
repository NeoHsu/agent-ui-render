use serde_json::{Map, Value};

use crate::{diagnostic::ValidationReport, domain, options::Limits};

use super::super::unsafe_content::collect_unsafe_string_paths;

pub(in crate::validate) fn validate_top_level_object<'a>(
    value: &'a Value,
    report: &mut ValidationReport,
) -> Option<&'a Map<String, Value>> {
    let Some(object) = value.as_object() else {
        report.error("$", "top-level value must be an object");
        return None;
    };
    Some(object)
}

pub(in crate::validate) fn add_unsafe_content_errors(value: &Value, report: &mut ValidationReport) {
    let unsafe_paths = collect_unsafe_string_paths(value, report.remaining_error_capacity());
    for path in unsafe_paths {
        report.error(
            path.clone(),
            format!("unsafe UI/code content detected at {path}"),
        );
    }
}

pub(in crate::validate) fn validate_optional_strings(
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

pub(in crate::validate) fn validate_presentation_options(
    object: &Map<String, Value>,
    path: &str,
    report: &mut ValidationReport,
) {
    validate_token(object, path, "theme", domain::THEMES, report);
    validate_token(object, path, "density", domain::DENSITIES, report);
    validate_token(object, path, "emphasis", domain::EMPHASES, report);
}

pub(in crate::validate) fn validate_token(
    object: &Map<String, Value>,
    path: &str,
    key: &str,
    allowed: &[&str],
    report: &mut ValidationReport,
) {
    if let Some(value) = object.get(key) {
        match value.as_str() {
            Some(text) if allowed.contains(&text) => {}
            Some(_) => report.error(
                format!("{path}.{key}"),
                format!("field '{key}' has unsupported value"),
            ),
            None => report.error(
                format!("{path}.{key}"),
                format!("field '{key}' must be a string when present"),
            ),
        }
    }
}

pub(in crate::validate) fn validate_optional_array<'a>(
    value: Option<&'a Value>,
    path: &str,
    type_error: &str,
    max: usize,
    label: &str,
    report: &mut ValidationReport,
) -> Option<&'a [Value]> {
    let value = value?;
    let Some(items) = value.as_array() else {
        report.error(path, type_error);
        return None;
    };
    validate_count(items.len(), max, path, label, report);
    Some(items)
}

pub(in crate::validate) fn validate_string_array(
    value: Option<&Value>,
    path: &str,
    label: &str,
    limits: &Limits,
    report: &mut ValidationReport,
) {
    let Some(value) = value else {
        return;
    };
    let Some(items) = value.as_array() else {
        report.error(path, format!("{label} must be an array when present"));
        return;
    };
    for (index, item) in items.iter().enumerate() {
        if let Some(text) = item.as_str() {
            validate_string_length(
                text,
                &format!("{path}[{index}]"),
                limits.max_string_chars,
                &format!("{label} entry"),
                report,
            );
        } else {
            report.error(
                format!("{path}[{index}]"),
                format!("{label} entries must be strings"),
            );
        }
    }
}

pub(in crate::validate) fn validate_dataset_id(
    dataset_id: &str,
    path: &str,
    report: &mut ValidationReport,
) {
    if dataset_id.is_empty() {
        report.error(path, "dataset id must not be empty");
    } else if !is_recommended_id(dataset_id) {
        report.warning(
            path.to_owned(),
            format!("dataset id '{dataset_id}' should be lower_snake_case"),
        );
    }
}

pub(in crate::validate) fn validate_unknown_fields(
    path: &str,
    object: &Map<String, Value>,
    allowed: &[&str],
    report: &mut ValidationReport,
) {
    for key in object.keys() {
        if !allowed.contains(&key.as_str()) {
            report.error(format!("{path}.{key}"), format!("unknown field '{key}'"));
        }
    }
}

pub(in crate::validate) fn validate_count(
    actual: usize,
    max: usize,
    path: &str,
    label: &str,
    report: &mut ValidationReport,
) {
    if actual > max {
        report.error(path, format!("{label} count {actual} exceeds max {max}"));
    }
}

pub(in crate::validate) fn validate_string_length(
    value: &str,
    path: &str,
    max: usize,
    label: &str,
    report: &mut ValidationReport,
) {
    let chars = value.chars().count();
    if chars > max {
        report.error(
            path,
            format!("{label} length {chars} chars exceeds max {max}"),
        );
    }
}

pub(in crate::validate) fn is_primitive(value: &Value) -> bool {
    matches!(
        value,
        Value::String(_) | Value::Number(_) | Value::Bool(_) | Value::Null
    )
}

pub(in crate::validate) fn is_recommended_id(value: &str) -> bool {
    if value.is_empty() {
        return false;
    }
    value
        .bytes()
        .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'_')
}
