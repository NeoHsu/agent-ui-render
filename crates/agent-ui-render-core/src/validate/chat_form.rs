//! Adapter-only contract. Forms are not report blocks or executable actions.
use std::collections::HashSet;

use serde::Deserialize;
use serde_json::Value;

use super::unsafe_content::collect_unsafe_string_paths;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Form {
    title: String,
    fields: Vec<Field>,
    preview: Option<Preview>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Field {
    label: String,
    #[serde(rename = "type")]
    kind: String,
    // Requiredness applies to answers, not the model's initial defaults.
    #[serde(default, rename = "required")]
    _required: bool,
    #[serde(default)]
    initial: Value,
    options: Option<Vec<String>>,
    min: Option<f64>,
    max: Option<f64>,
    step: Option<f64>,
}

#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase", deny_unknown_fields)]
enum Preview {
    Growth {
        base: usize,
        rate: usize,
        months: usize,
        unit: String,
    },
    Filter {
        category: Option<usize>,
        range: Option<usize>,
        rows: Vec<(String, String, f64)>,
        unit: String,
    },
}

fn text(s: &str, max: usize) -> bool {
    !s.is_empty()
        && s.trim() == s
        && s.encode_utf16().count() <= max
        && !s.chars().any(|c| {
            c.is_control() || matches!(c, '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
        })
}

fn unique(items: &[String]) -> bool {
    items.iter().collect::<HashSet<_>>().len() == items.len()
}

fn valid_range(value: &Value) -> bool {
    matches!(value.as_array().map(Vec::as_slice),
        Some([Value::String(a), Value::String(b)]) if date(a) && date(b) && a <= b)
}

// Date inputs and local filters share a sortable four-digit ISO calendar date.
fn date(s: &str) -> bool {
    if s.len() != 10 || !s.is_ascii() || &s[4..5] != "-" || &s[7..8] != "-" {
        return false;
    }
    if !s
        .bytes()
        .enumerate()
        .all(|(i, c)| matches!(i, 4 | 7) || c.is_ascii_digit())
    {
        return false;
    }
    let year = s[..4].parse::<u16>().unwrap_or(0);
    let month = s[5..7].parse::<u8>().unwrap_or(0);
    let day = s[8..].parse::<u8>().unwrap_or(0);
    let last = match month {
        2 if year.is_multiple_of(400) || (year.is_multiple_of(4) && !year.is_multiple_of(100)) => {
            29
        }
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => 0,
    };
    year > 0 && (1..=last).contains(&day)
}

impl Field {
    fn check(&self) -> Result<(), &'static str> {
        let kind = self.kind.as_str();
        let options = self.options.as_deref().unwrap_or_default();
        if matches!(kind, "select" | "radio" | "multi") {
            if !(1..=20).contains(&options.len())
                || !unique(options)
                || !options.iter().all(|s| text(s, 60))
            {
                return Err("provide 1–20 unique, nonempty choices");
            }
        } else if self.options.is_some() {
            return Err("options only apply to select, radio or multi");
        }
        if !matches!(kind, "number" | "slider")
            && (self.min.is_some() || self.max.is_some() || self.step.is_some())
        {
            return Err("min/max/step only apply to number or slider");
        }
        if matches!(kind, "number" | "slider") {
            return self.check_numeric();
        }
        self.check_initial(options)
    }

    fn check_initial(&self, options: &[String]) -> Result<(), &'static str> {
        let kind = self.kind.as_str();
        let initial = &self.initial;
        let empty = initial.is_null();
        let valid = match kind {
            "text" | "textarea" => {
                empty
                    || initial
                        .as_str()
                        .is_some_and(|v| text(v, if kind == "text" { 160 } else { 1000 }))
            }
            "checkbox" | "switch" => empty || initial.is_boolean(),
            "date" => empty || initial.as_str().is_some_and(date),
            "dateRange" => empty || valid_range(initial),
            "select" | "radio" => {
                empty
                    || initial
                        .as_str()
                        .is_some_and(|v| options.iter().any(|s| s == v))
            }
            "multi" => {
                empty
                    || initial.as_array().is_some_and(|values| {
                        let mut seen = HashSet::new();
                        values.iter().all(|v| {
                            v.as_str().is_some_and(|s| {
                                seen.insert(s) && options.iter().any(|item| item == s)
                            })
                        })
                    })
            }
            _ => return Err("unsupported field type"),
        };
        if !valid {
            return Err("initial must match field type and choices");
        }
        Ok(())
    }

    fn check_numeric(&self) -> Result<(), &'static str> {
        let slider = self.kind == "slider";
        if slider && (self.min.is_none() || self.max.is_none() || self.initial.is_null()) {
            return Err("slider needs min, max and initial");
        }
        let min = self.min.unwrap_or(-1e12);
        let max = self.max.unwrap_or(1e12);
        let step = self.step.or(slider.then_some(1.0));
        if min < -1e12
            || max > 1e12
            || min >= max
            || step.is_some_and(|s| !(1e-6..=max - min).contains(&s))
        {
            return Err("invalid numeric bounds or step");
        }
        if step.is_some() && self.min.is_none() {
            return Err("provide min when setting a step");
        }
        if self.initial.is_null() {
            return Ok(());
        }
        let value = self.initial.as_f64().ok_or("initial must be numeric")?;
        if !(min..=max).contains(&value) {
            return Err("initial must be in range");
        }
        if let Some(step) = step {
            let n = (value - min) / step;
            if (n - n.round()).abs() >= 1e-6 {
                return Err("initial must align with step from min");
            }
        }
        Ok(())
    }
}

impl Preview {
    fn check(&self, fields: &[Field]) -> Result<(), &'static str> {
        let unit = match self {
            Self::Growth {
                base,
                rate,
                months,
                unit,
            } => {
                check_growth(fields, *base, *rate, *months)?;
                unit
            }
            Self::Filter {
                category,
                range,
                rows,
                unit,
            } => {
                check_filter(fields, *category, *range, rows)?;
                unit
            }
        };
        if !text(unit, 12) {
            return Err("use a short, plain-text unit");
        }
        Ok(())
    }
}

fn check_growth(
    fields: &[Field],
    base: usize,
    rate: usize,
    months: usize,
) -> Result<(), &'static str> {
    let numeric = |i: usize| {
        fields
            .get(i)
            .is_some_and(|f| matches!(f.kind.as_str(), "number" | "slider"))
    };
    if base == rate || base == months || rate == months || !numeric(base) || !numeric(rate) {
        return Err(
            "growth: use distinct numeric base and rate fields and a separate months field",
        );
    }
    let valid_months = fields.get(months).is_some_and(|f| {
        numeric(months)
            || (matches!(f.kind.as_str(), "select" | "radio")
                && f.options.as_ref().is_some_and(|choices| {
                    choices
                        .iter()
                        .all(|s| s.parse::<u8>().is_ok_and(|n| (1..=60).contains(&n)))
                }))
    });
    if !valid_months {
        return Err("growth: months must refer to a numeric field or choices of 1–60 months");
    }
    if fields[base].initial.as_f64().is_some_and(|v| v < 0.0)
        || fields[rate]
            .initial
            .as_f64()
            .is_some_and(|v| !(-100.0..=100.0).contains(&v))
        || fields[months]
            .initial
            .as_f64()
            .is_some_and(|v| v.fract() != 0.0 || !(1.0..=60.0).contains(&v))
    {
        return Err(
            "growth: start with base >= 0, rate -100 to 100 percent, and 1–60 whole months",
        );
    }
    Ok(())
}

fn check_filter(
    fields: &[Field],
    category: Option<usize>,
    range: Option<usize>,
    rows: &[(String, String, f64)],
) -> Result<(), &'static str> {
    if category.is_none() && range.is_none() || !(1..=500).contains(&rows.len()) {
        return Err("filter: provide a category or range index and 1–500 rows");
    }
    if range.is_some_and(|i| fields.get(i).is_none_or(|f| f.kind != "dateRange")) {
        return Err("filter: range must refer to a dateRange field");
    }
    let categories = if let Some(i) = category {
        let Some(f) = fields
            .get(i)
            .filter(|f| matches!(f.kind.as_str(), "select" | "multi" | "radio"))
        else {
            return Err("filter: category must refer to a choice field");
        };
        f.options.as_deref()
    } else {
        None
    };
    if rows.iter().any(|(d, c, v)| {
        !date(d)
            || !text(c, 60)
            || v.abs() > 1e12
            || categories.is_some_and(|options| !options.contains(c))
    }) {
        return Err("filter: use [YYYY-MM-DD, category from options, numeric amount] rows");
    }
    Ok(())
}

// The bridge returns the original JSON, not a reserialized Rust struct. Don't
// let serde turn explicit nulls into absent properties for only some hosts.
fn contains_null(value: &Value) -> bool {
    match value {
        Value::Null => true,
        Value::Object(map) => map.values().any(contains_null),
        Value::Array(items) => items.iter().any(contains_null),
        _ => false,
    }
}

/// Validate a chat form definition, never a user's answers. Only trusted host
/// controls can bind fields to a local computation or return reviewed text.
#[doc(hidden)]
pub fn validate_chat_form(value: &Value) -> Result<(), String> {
    if !collect_unsafe_string_paths(value, 1).is_empty() {
        return Err("unsafe content in form".into());
    }
    if contains_null(value) {
        return Err("omit optional form properties instead of using null".into());
    }
    let form: Form = serde_json::from_value(value.clone()).map_err(|e| e.to_string())?;
    if !text(&form.title, 100) || !(1..=12).contains(&form.fields.len()) {
        return Err("provide a plain title and 1–12 fields".into());
    }
    let mut labels = HashSet::new();
    for (i, f) in form.fields.iter().enumerate() {
        if !text(&f.label, 80) || !labels.insert(&f.label) {
            return Err(format!("fields[{i}]: use a unique, plain label"));
        }
        f.check().map_err(|e| format!("fields[{i}]: {e}"))?;
    }
    if let Some(preview) = form.preview {
        preview.check(&form.fields)?;
    }
    Ok(())
}
