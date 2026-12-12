//! One bounded, non-interactive chart. Never parse authored markup or paths.
mod canvas;

use std::{collections::HashSet, num::NonZeroUsize};

use crate::{
    chart::{column_index, first_non_measure_column, measure_keys, numeric_value},
    domain::{Column, Report, VIEW_INTENT_COMPARISON, VIEW_INTENT_TREND, ViewIntent},
};

use super::formatting::{cell_plain, column_label};

#[derive(Clone, Copy)]
pub struct ImageOptions {
    pub width: u32,
    pub dark: bool,
}

fn views(report: &Report) -> impl Iterator<Item = (Option<&str>, &ViewIntent)> {
    report.views.iter().map(|v| (None, v)).chain(
        report
            .panels
            .iter()
            .flat_map(|p| p.views.iter().map(|v| (Some(p.label.as_str()), v))),
    )
}

pub fn render_png(
    report: &Report,
    view: NonZeroUsize,
    options: ImageOptions,
) -> Result<Vec<u8>, &'static str> {
    let (panel, view) = views(report)
        .nth(view.get() - 1)
        .ok_or("PNG view not found")?;
    Chart::new(report, panel, view)?.draw(options)
}

// Strip terminal and directional controls, and bound the work for layout/font selection.
pub(super) fn plain(text: &str, limit: usize) -> String {
    if limit == 0 {
        return String::new();
    }
    let mut out = String::new();
    let mut len = 0;
    for c in text.chars() {
        if len + c.len_utf16() > limit {
            if len == limit {
                out.pop();
            }
            out.push('…');
            break;
        }
        let c = if c.is_control()
            || matches!(c, '\u{061c}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2066}'..='\u{2069}' | '\u{feff}')
        {
            ' '
        } else {
            c
        };
        len += c.len_utf16();
        out.push(c);
    }
    out
}

pub(super) fn amount(value: f64, percent: bool, signed: bool) -> Result<String, &'static str> {
    let n = if percent { value * 100.0 } else { value };
    if !n.is_finite() {
        return Err("Measure outside display range");
    }
    let sign = if n < 0.0 {
        "-"
    } else if signed && n > 0.0 {
        "+"
    } else {
        ""
    };
    // Drop multiplication noise such as 0.07 * 100 = 7.000000000000001.
    let raw = if percent {
        format!("{:.14e}", n.abs())
            .parse::<f64>()
            .map_err(|_| "Invalid percent")?
            .to_string()
    } else {
        n.abs().to_string()
    };
    let (whole, fraction) = raw.split_at(raw.find('.').unwrap_or(raw.len()));
    let mut text = sign.to_owned();
    for (i, digit) in whole.chars().enumerate() {
        if i > 0 && (whole.len() - i).is_multiple_of(3) {
            text.push(',');
        }
        text.push(digit);
    }
    text.push_str(fraction);
    if percent {
        text.push('%');
    }
    Ok(text)
}

fn label(column: &Column, value: &serde_json::Value) -> Result<String, &'static str> {
    if let Some(n) = value.as_f64() {
        return amount(n, column.column_type.as_deref() == Some("percent"), false);
    }
    Ok(plain(&cell_plain(Some(value)), 80))
}

// Keep full values in the attachment description. A shortened raster label
// always carries a visible approximation mark, including for tiny fractions.
fn tick(n: f64, percent: bool, signed: bool, exact: &str) -> String {
    if exact.len() <= 10 {
        return exact.to_owned();
    }
    let n = if percent { n * 100.0 } else { n };
    let suffix = if percent { "%" } else { "" };
    if (0.01..1e7).contains(&n.abs()) {
        let rounded = (n * 100.0).round() / 100.0;
        if let Ok(s) = amount(rounded, false, signed)
            && s.len() + suffix.len() <= 10
        {
            return format!("~{s}{suffix}");
        }
    }
    let sign = if signed && n > 0.0 { "+" } else { "" };
    format!("~{sign}{n:.2e}{suffix}")
}

struct Point {
    name: String,
    value: String,
    tick: String,
    position: f32,
    fraction: f32,
}

pub(super) struct Chart {
    title: String,
    measure: String,
    line: bool,
    points: Vec<Point>,
    zero: f32,
    total: usize,
}

// Keep sequence positions and both extrema of each interior bucket, matching
// integrations/shared/series.ts. Rank over the entire source before clipping.
fn indices(values: &[f64], line: bool) -> Vec<usize> {
    let n = values.len();
    if !line || n <= 24 {
        let mut rows: Vec<_> = (0..n).collect();
        if !line {
            rows.sort_by(|&a, &b| values[b].total_cmp(&values[a]));
            rows.truncate(10);
        }
        return rows;
    }
    let mut selected = vec![0];
    for bucket in 0..11 {
        let start = 1 + bucket * (n - 2) / 11;
        let stop = 1 + (bucket + 1) * (n - 2) / 11;
        let (mut min, mut max) = (start, start);
        for i in start + 1..stop {
            if values[i] < values[min] {
                min = i;
            }
            if values[i] > values[max] {
                max = i;
            }
        }
        selected.push(min.min(max));
        if min != max {
            selected.push(min.max(max));
        }
    }
    selected.push(n - 1);
    selected
}

impl Chart {
    pub fn new(
        report: &Report,
        panel: Option<&str>,
        view: &ViewIntent,
    ) -> Result<Self, &'static str> {
        let line = match view.intent.as_str() {
            VIEW_INTENT_TREND => true,
            VIEW_INTENT_COMPARISON => false,
            _ => return Err("PNG supports semantic trends and comparisons only"),
        };
        let ds = report.datasets.get(&view.data).ok_or("Missing dataset")?;
        let measures = measure_keys(ds, view);
        let [key] = measures.as_slice() else {
            return Err("PNG needs exactly one measure");
        };
        let x_key = view
            .x
            .clone()
            .or_else(|| first_non_measure_column(ds, &measures));
        let x = column_index(ds, x_key.as_deref()).ok_or("Missing label column")?;
        let y = column_index(ds, Some(key)).ok_or("Missing measure column")?;
        if ds.rows.is_empty() {
            return Err("No source rows");
        }
        let mut seen = HashSet::new();
        let mut values = Vec::with_capacity(ds.rows.len());
        for row in &ds.rows {
            let name = row
                .get(x)
                .filter(|v| !v.is_null() && v.as_str().is_none_or(|s| !s.trim().is_empty()))
                .ok_or("Missing chart label")?;
            if !line && !seen.insert(label(&ds.columns[x], name)?) {
                return Err("Aggregate duplicate categories before ranking");
            }
            values.push(numeric_value(row, y).ok_or("Missing or non-numeric measure")?);
        }
        let initial = if line { values[0] } else { 0.0 };
        let low = values.iter().copied().fold(initial, f64::min);
        let high = values.iter().copied().fold(initial, f64::max);
        let scale = if (high - low).is_finite() { 1.0 } else { 2.0 };
        let span = high / scale - low / scale;
        let fraction = |v| {
            if span == 0.0 {
                0.5
            } else {
                ((v / scale - low / scale) / span) as f32
            }
        };
        let mut points = Vec::new();
        let percent = ds.columns[y].column_type.as_deref() == Some("percent");
        for i in indices(&values, line) {
            let value = amount(values[i], percent, !line)?;
            points.push(Point {
                name: label(&ds.columns[x], &ds.rows[i][x])?,
                tick: tick(values[i], percent, !line, &value),
                value,
                position: if values.len() == 1 {
                    0.5
                } else {
                    i as f32 / (values.len() - 1) as f32
                },
                fraction: fraction(values[i]),
            });
        }
        let mut measure = column_label(ds, key);
        if let Some(unit) = ds.columns[y].unit.as_deref().filter(|s| !s.is_empty()) {
            measure.push_str(&format!(" ({unit})"));
        }
        let title = view
            .title
            .as_deref()
            .or(report.title.as_deref())
            .unwrap_or(if line { "Trend" } else { "Ranking" });
        let title = panel.map_or_else(|| title.to_owned(), |p| format!("{p} · {title}"));
        Ok(Self {
            title: plain(&title, 100),
            measure: plain(&measure, 80),
            line,
            points,
            zero: if line { 0.0 } else { fraction(0.0) },
            total: values.len(),
        })
    }

    fn note(&self) -> String {
        if self.total == self.points.len() {
            return String::new();
        }
        let kind = if self.line { "Sample" } else { "Top" };
        format!("{kind} {} / {}", self.points.len(), self.total)
    }

    pub fn description(&self) -> String {
        let facts = self
            .points
            .iter()
            .enumerate()
            .filter(|(i, _)| {
                !self.line || self.points.len() <= 3 || *i == 0 || *i + 1 == self.points.len()
            })
            .map(|(_, p)| format!("{}: {}", p.name, p.value))
            .collect::<Vec<_>>();
        let heading = format!("{} · {} {}", self.title, self.measure, self.note());
        format!("{}\n{}", heading.trim_end(), facts.join(" | "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn preserves_extrema_and_order() {
        let mut v = vec![0.; 500];
        v[122] = 999.;
        v[123] = -30.;
        let sample = indices(&v, true);
        assert!(sample.len() <= 24 && sample.windows(2).all(|w| w[0] < w[1]));
        for i in [0, 122, 123, 499] {
            assert!(sample.contains(&i));
        }
        assert_eq!(indices(&v, false)[0], 122);
        assert_eq!(amount(0.125, true, true).unwrap(), "+12.5%");
        assert_eq!(amount(0.07, true, false).unwrap(), "7%");
        assert_eq!(
            tick(109812.345678, false, false, "109,812.345678"),
            "~109,812.35"
        );
        assert_eq!(tick(1e-12, false, true, "+0.000000000001"), "~+1.00e-12");
        assert_eq!(plain("abc", 0), "");
        assert_eq!(plain("A\u{202e}BC", 3), "A …");
    }

    #[test]
    fn signed_domain_and_missing_data() {
        let input = json!({"version":1,"d":[["d",[["k","s"],["y","n"]],[["b",-5],["a",35],["c",0]]]],"v":[["b",0,0,[1]]]});
        let mut r = crate::normalize_report(&input).unwrap().input;
        let get = |r: &Report| Chart::new(r, None, &r.views[0]);
        let c = get(&r).unwrap();
        assert_eq!(c.zero, 0.125);
        assert_eq!(c.points[0].value, "+35");
        assert_eq!(c.points[1].fraction, c.zero);
        assert_eq!(c.points[2].fraction, 0.0);
        r.datasets.get_mut("d").unwrap().rows[0][0] = json!("c");
        assert!(get(&r).is_err());
        r.datasets.get_mut("d").unwrap().rows[0][1] = json!(null);
        assert!(get(&r).is_err());
        r.datasets.get_mut("d").unwrap().rows.clear();
        assert!(get(&r).is_err());
    }
}
