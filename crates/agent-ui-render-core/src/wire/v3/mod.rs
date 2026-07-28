mod options;

pub(crate) use options::{ViewPresentation, split_view_presentation};

pub const VERSION: u64 = 3;

pub const TOP_LEVEL_KEYS: &[&str] = &[
    "version",
    "t",
    "s",
    "theme",
    "themeControl",
    "density",
    "emphasis",
    "d",
    "m",
    "v",
    "a",
    "md",
    "dict",
    "i",
    "as",
    "panels",
];

pub const PANEL_CONTENT_KEYS: &[&str] = &["t", "s", "info", "m", "v", "a", "md", "i", "as"];
pub const THEME_CONTROL_KEYS: &[&str] = &["light", "dark", "default"];
pub const VIEW_PRESENTATION_KEYS: &[&str] = &["t", "info", "span"];

#[must_use]
pub fn is_panel_id(value: &str) -> bool {
    let mut segments = value.split('-');
    let Some(first) = segments.next() else {
        return false;
    };
    if first.is_empty()
        || !first.as_bytes()[0].is_ascii_lowercase()
        || !first
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    {
        return false;
    }
    segments.all(|segment| {
        !segment.is_empty()
            && segment
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
    })
}
