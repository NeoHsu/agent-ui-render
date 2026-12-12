//! Discord's standard message embeds, not Components V2. The caller owns
//! multipart transport. Only renderer-generated attachment URLs are emitted.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

use super::{
    ImageOptions,
    formatting::cell_plain,
    png_chart::{Chart, amount, plain},
};
use crate::domain::{
    Dataset, Metric, Report, VIEW_INTENT_PRECISE_RECORDS, ViewIntent, selected_column_indexes,
};

const LIMIT: usize = 5;

// Fenced text prevents authored markdown (including links and mentions) from
// being interpreted. Per-embed budgets keep all text below 6000 UTF-16 units.
fn literal(s: &str, max: usize) -> String {
    plain(s, max).replace('`', "ˋ")
}

fn embed(body: &str) -> Value {
    json!({"description": format!("```\n{body}\n```")})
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

fn records(ds: &Dataset, view: &ViewIntent) -> String {
    let mut columns = selected_column_indexes(ds, view);
    if columns.is_empty() {
        columns.extend(0..ds.columns.len());
    }
    let total = columns.len();
    columns.truncate(4);
    let mut body = columns
        .iter()
        .map(|&i| {
            let col = &ds.columns[i];
            let mut name = literal(col.label.as_deref().unwrap_or(&col.key), 40);
            if let Some(unit) = col.unit.as_deref().filter(|u| !u.is_empty()) {
                name.push_str(&format!(" ({})", literal(unit, 16)));
            }
            name
        })
        .collect::<Vec<_>>()
        .join(" | ");
    let mut shown = 0;
    for row in ds.rows.iter().take(10) {
        let line = columns
            .iter()
            .map(|&i| {
                cell(
                    row.get(i).unwrap_or(&Value::Null),
                    ds.columns[i].column_type.as_deref(),
                )
            })
            .collect::<Vec<_>>()
            .join(" | ");
        if body.encode_utf16().count() + line.encode_utf16().count() > 630 {
            break;
        }
        body.push('\n');
        body.push_str(&line);
        shown += 1;
    }
    if ds.rows.is_empty() {
        body.push_str("\nNo rows.");
    }
    if shown < ds.rows.len() || columns.len() < total {
        body.push_str(&format!(
            "\n{shown}/{} rows · {}/{total} columns",
            ds.rows.len(),
            columns.len()
        ));
    }
    body
}

#[derive(Default)]
struct Message {
    embeds: Vec<Value>,
    files: Vec<Value>,
    attachments: Vec<Value>,
    count: usize,
}

impl Message {
    fn block(&mut self, make: impl FnOnce(&mut Self) -> Value) {
        self.count += 1;
        if self.count <= LIMIT {
            let block = make(self);
            self.embeds.push(block);
        }
    }

    fn view(
        &mut self,
        report: &Report,
        panel: Option<&str>,
        view: &ViewIntent,
        options: ImageOptions,
    ) -> Value {
        let result = Chart::new(report, panel, view)
            .and_then(|chart| Ok((chart.draw(options)?, chart.description())));
        let reason = match result {
            Ok((bytes, description)) => {
                let id = self.files.len();
                let filename = format!("chart-{id}.png");
                let facts = description
                    .lines()
                    .map(|l| literal(l, 460))
                    .collect::<Vec<_>>()
                    .join("\n");
                self.files.push(json!({"id":id, "filename":filename, "content_type":"image/png", "base64":STANDARD.encode(bytes)}));
                self.attachments
                    .push(json!({"id":id, "filename":filename, "description":facts}));
                return json!({"image":{"url":format!("attachment://{filename}")}});
            }
            Err(reason) => reason,
        };
        let scope = panel.map_or(String::new(), |s| format!("{} · ", literal(s, 50)));
        let title = literal(view.title.as_deref().unwrap_or(&view.data), 70);
        let note = if view.intent == VIEW_INTENT_PRECISE_RECORDS {
            String::new()
        } else {
            format!("Source rows, no chart: {reason}\n")
        };
        let rows = report
            .datasets
            .get(&view.data)
            .map_or_else(|| "No source dataset.".to_owned(), |ds| records(ds, view));
        embed(&format!("{scope}{title}\n{note}{rows}"))
    }
}

pub fn render_discord(report: &Report, options: ImageOptions) -> Result<Value, &'static str> {
    if !(320..=1024).contains(&options.width) {
        return Err("PNG width must be 320–1024");
    }
    let mut message = Message::default();
    let mut header = json!({"title": literal(report.title.as_deref().unwrap_or("Report"), 100)});
    if let Some(summary) = &report.summary {
        header["description"] = json!(format!("`{}`", literal(summary, 240)));
    }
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
            message.block(|_| {
                embed(&format!(
                    "{prefix}{}: {}",
                    literal(&alert.level, 20),
                    literal(&alert.content, 700)
                ))
            });
        }
        for metric in metrics {
            message.block(|_| {
                let label = literal(&metric.label, 100);
                let value = literal(&metric_text(metric), 760);
                json!({"fields":[{"name":format!("`{prefix}{label}`"),"value":format!("**`{value}`**")} ]})
            });
        }
        for text in insights.iter().chain(markdown.iter().map(|m| &m.content)) {
            message.block(|_| embed(&format!("{prefix}{}", literal(text, 900))));
        }
        for view in views {
            message.block(|msg| msg.view(report, panel, view, options));
        }
        for text in assumptions {
            message.block(|_| embed(&format!("{prefix}Assumption: {}", literal(text, 900))));
        }
    }
    if message.count > LIMIT {
        let omitted = message.count - LIMIT;
        let noun = if omitted == 1 { "block" } else { "blocks" };
        header["footer"] = json!({"text":format!("{omitted} additional {noun} not previewed.")});
    }
    // Let a chart stand on its own; the filename's alt text holds its facts.
    if message.embeds.len() == 1 && message.embeds[0].get("image").is_some() {
        header["image"] = message.embeds.remove(0)["image"].take();
    }
    message.embeds.insert(0, header);
    Ok(
        json!({"payload_json": {"allowed_mentions":{"parse":[]}, "embeds":message.embeds, "attachments":message.attachments}, "files":message.files}),
    )
}
