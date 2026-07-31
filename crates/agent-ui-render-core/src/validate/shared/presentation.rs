use serde_json::{Map, Value};

use crate::{
    diagnostic::ValidationReport,
    domain,
    options::Limits,
    wire::{compact, v3},
};

use super::general::{
    validate_count, validate_string_length, validate_token, validate_unknown_fields,
};

pub(in crate::validate) fn validate_panels_array<'a>(
    value: Option<&'a Value>,
    required_error: &str,
    limits: &Limits,
    report: &mut ValidationReport,
) -> Option<&'a [Value]> {
    let Some(value) = value else {
        report.error("$.panels", required_error);
        return None;
    };
    let Some(panels) = value.as_array() else {
        report.error("$.panels", "field 'panels' must be an array");
        return None;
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
    Some(panels)
}

pub(in crate::validate) fn validate_theme_control(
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

pub(in crate::validate) fn is_alert_level_code(value: &str) -> bool {
    compact::is_alert_level_code(value)
}

pub(in crate::validate) fn is_alert_level(value: &str) -> bool {
    domain::ALERT_LEVELS.contains(&value)
}

pub(in crate::validate) fn normalized_view_requires_x(intent: &str) -> bool {
    matches!(
        intent,
        domain::VIEW_INTENT_TREND
            | domain::VIEW_INTENT_COMPARISON
            | domain::VIEW_INTENT_DISTRIBUTION
            | domain::VIEW_INTENT_COMPOSITION
            | domain::VIEW_INTENT_RELATIONSHIP
    )
}

pub(in crate::validate) fn normalized_view_requires_measures(intent: &str) -> bool {
    matches!(
        intent,
        domain::VIEW_INTENT_TREND
            | domain::VIEW_INTENT_COMPARISON
            | domain::VIEW_INTENT_COMPOSITION
            | domain::VIEW_INTENT_RELATIONSHIP
    )
}
