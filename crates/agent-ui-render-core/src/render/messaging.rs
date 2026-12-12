//! Bounded report facts for message renderers. No platform markup or transport.
use serde_json::Value;

use super::{
    ImageOptions,
    formatting::cell_plain,
    png_chart::{Chart, amount, plain as literal},
};
use crate::domain::{
    Dataset, Metric, Report, VIEW_INTENT_PRECISE_RECORDS, ViewIntent, selected_column_indexes,
};

const LIMIT: usize = 5;

pub(super) enum Block {
    Text(String),
    Records {
        title: String,
        rows: Vec<Vec<String>>,
        note: String,
    },
    Metric {
        label: String,
        value: String,
    },
    Chart {
        png: Vec<u8>,
        description: String,
    },
}

fn cell(value: &Value, kind: Option<&str>) -> String {
    if let Some(n) = value.as_f64() {
        return amount(n, kind == Some("percent"), false)
            .unwrap_or_else(|_| "out of range".to_owned());
    }
    literal(&cell_plain(Some(value)), 80)
}

fn metric_text(metric: &Metric) -> String {
    let mut line = cell(&metric.value, metric.format.as_deref());
    if let Some(unit) = &metric.unit {
        line.push_str(&format!(" {}", literal(unit, 24)));
    }
    if let Some(delta) = &metric.delta {
        let value = amount(
            delta.value,
            delta.format.as_deref() == Some("percent"),
            true,
        )
        .unwrap_or_default();
        line.push_str(&format!(
            " · {value} {}",
            literal(delta.label.as_deref().unwrap_or_default(), 100)
        ));
    }
    line
}

fn records(ds: &Dataset, view: &ViewIntent, title: String) -> Block {
    let mut columns = selected_column_indexes(ds, view);
    if columns.is_empty() {
        columns.extend(0..ds.columns.len());
    }
    let total = columns.len();
    columns.truncate(4);
    let header = columns
        .iter()
        .map(|&i| {
            let col = &ds.columns[i];
            let mut name = literal(col.label.as_deref().unwrap_or(&col.key), 40);
            if let Some(unit) = col.unit.as_deref().filter(|u| !u.is_empty()) {
                name.push_str(&format!(" ({})", literal(unit, 16)));
            }
            name
        })
        .collect::<Vec<_>>();
    let mut length = header.join(" | ").encode_utf16().count();
    let mut rows = vec![header];
    for row in ds.rows.iter().take(10) {
        let line = columns
            .iter()
            .map(|&i| {
                cell(
                    row.get(i).unwrap_or(&Value::Null),
                    ds.columns[i].column_type.as_deref(),
                )
            })
            .collect::<Vec<_>>();
        length += line.join(" | ").encode_utf16().count();
        if length > 630 {
            break;
        }
        length += 1;
        rows.push(line);
    }
    let shown = rows.len() - 1;
    let mut note = Vec::new();
    if ds.rows.is_empty() {
        note.push("No rows.".to_owned());
    }
    if shown < ds.rows.len() || columns.len() < total {
        note.push(format!(
            "{shown}/{} rows · {}/{total} columns",
            ds.rows.len(),
            columns.len()
        ));
    }
    Block::Records {
        title,
        rows,
        note: note.join("\n"),
    }
}

#[derive(Default)]
pub(super) struct Preview {
    pub title: String,
    pub summary: Option<String>,
    pub blocks: Vec<Block>,
    pub omitted: usize,
}

impl Preview {
    fn block(&mut self, make: impl FnOnce() -> Block) {
        if self.blocks.len() < LIMIT {
            self.blocks.push(make());
        } else {
            self.omitted += 1;
        }
    }

    fn view(
        report: &Report,
        panel: Option<&str>,
        view: &ViewIntent,
        options: ImageOptions,
    ) -> Block {
        let result = Chart::new(report, panel, view)
            .and_then(|chart| Ok((chart.draw(options)?, chart.description())));
        let reason = match result {
            Ok((bytes, description)) => {
                let description = description
                    .lines()
                    .map(|l| literal(l, 460))
                    .collect::<Vec<_>>()
                    .join("\n");
                return Block::Chart {
                    png: bytes,
                    description,
                };
            }
            Err(reason) => reason,
        };
        let scope = panel.map_or(String::new(), |s| format!("{} · ", literal(s, 50)));
        let title = literal(view.title.as_deref().unwrap_or(&view.data), 70);
        let mut heading = format!("{scope}{title}");
        if view.intent != VIEW_INTENT_PRECISE_RECORDS {
            heading.push_str(&format!("\nSource rows, no chart: {reason}"));
        }
        match report.datasets.get(&view.data) {
            Some(ds) => records(ds, view, heading),
            None => Block::Text(format!("{heading}\nNo source dataset.")),
        }
    }
}

pub(super) fn preview(report: &Report, options: ImageOptions) -> Result<Preview, &'static str> {
    if !(320..=1024).contains(&options.width) {
        return Err("PNG width must be 320–1024");
    }
    let mut message = Preview {
        title: literal(report.title.as_deref().unwrap_or("Report"), 100),
        summary: report.summary.as_deref().map(|s| literal(s, 240)),
        ..Preview::default()
    };
    let root = (
        None,
        &report.alerts,
        &report.metrics,
        &report.insights,
        &report.markdown,
        &report.views,
        &report.assumptions,
    );
    let panels = report.panels.iter().map(|p| {
        (
            Some(p.label.as_str()),
            &p.alerts,
            &p.metrics,
            &p.insights,
            &p.markdown,
            &p.views,
            &p.assumptions,
        )
    });
    for (panel, alerts, metrics, insights, markdown, views, assumptions) in
        std::iter::once(root).chain(panels)
    {
        let prefix = panel.map_or(String::new(), |s| format!("{} · ", literal(s, 50)));
        for alert in alerts {
            message.block(|| {
                Block::Text(format!(
                    "{prefix}{}: {}",
                    literal(&alert.level, 20),
                    literal(&alert.content, 700)
                ))
            });
        }
        for metric in metrics {
            message.block(|| Block::Metric {
                label: format!("{prefix}{}", literal(&metric.label, 100)),
                value: literal(&metric_text(metric), 760),
            });
        }
        for text in insights.iter().chain(markdown.iter().map(|m| &m.content)) {
            message.block(|| Block::Text(format!("{prefix}{}", literal(text, 900))));
        }
        for view in views {
            message.block(|| Preview::view(report, panel, view, options));
        }
        for text in assumptions {
            message.block(|| Block::Text(format!("{prefix}Assumption: {}", literal(text, 900))));
        }
    }
    Ok(message)
}
