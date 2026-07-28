use serde_json::Value;

use crate::domain;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ViewPresentation {
    pub title: Option<String>,
    pub methodology: Option<String>,
    pub layout: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ViewPresentationError {
    pub key: &'static str,
    pub message: String,
}

pub fn split_view_presentation(
    value: &Value,
) -> Result<(Value, ViewPresentation, bool), ViewPresentationError> {
    let tuple = value.as_array().ok_or_else(|| ViewPresentationError {
        key: "",
        message: "view must be a tuple array".to_owned(),
    })?;
    let Some(options) = tuple.last().and_then(Value::as_object) else {
        return Ok((value.clone(), ViewPresentation::default(), false));
    };

    let title = optional_string(options.get("t"), "t", "option 't'")?;
    let methodology = optional_string(options.get("info"), "info", "option 'info'")?;
    let layout = match options.get("span") {
        None => None,
        Some(value) => {
            let Some(layout) = value.as_str() else {
                return Err(ViewPresentationError {
                    key: "span",
                    message: "option 'span' must be a string".to_owned(),
                });
            };
            if !domain::VIEW_LAYOUTS.contains(&layout) {
                return Err(ViewPresentationError {
                    key: "span",
                    message: "option 'span' must be 'auto', 'half', or 'full'".to_owned(),
                });
            }
            Some(layout.to_owned())
        }
    };

    let mut planner_value = value.clone();
    if let Some(planner_options) = planner_value
        .as_array_mut()
        .and_then(|items| items.last_mut())
        .and_then(Value::as_object_mut)
    {
        planner_options.remove("info");
        planner_options.remove("span");
    }

    Ok((
        planner_value,
        ViewPresentation {
            title,
            methodology,
            layout,
        },
        true,
    ))
}

fn optional_string(
    value: Option<&Value>,
    key: &'static str,
    label: &str,
) -> Result<Option<String>, ViewPresentationError> {
    value
        .map(|value| {
            value
                .as_str()
                .map(ToOwned::to_owned)
                .ok_or_else(|| ViewPresentationError {
                    key,
                    message: format!("{label} must be a string"),
                })
        })
        .transpose()
}
