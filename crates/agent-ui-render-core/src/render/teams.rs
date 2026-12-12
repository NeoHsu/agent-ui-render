//! A sendable Adaptive Card with no external resources. Only a trusted Bot
//! can replace chart summaries with approved, directly accessible HTTPS images.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

use super::{
    ImageOptions,
    messaging::{Block, preview},
};
use crate::domain::Report;

// TextRun, unlike TextBlock and FactSet, does not interpret Markdown.
fn text(value: &str, bold: bool) -> Value {
    let weight = if bold { "bolder" } else { "default" };
    json!({"type":"RichTextBlock", "inlines":[{"type":"TextRun", "text":value, "weight":weight}]})
}

fn table(rows: &[Vec<String>]) -> Value {
    let columns = vec![json!({"width":1}); rows[0].len()];
    let rows = rows
        .iter()
        .enumerate()
        .map(|(i, row)| {
            let cells = row
                .iter()
                .map(|cell| json!({"type":"TableCell", "items":[text(cell, i == 0)]}))
                .collect::<Vec<_>>();
            json!({"type":"TableRow", "cells":cells})
        })
        .collect::<Vec<_>>();
    json!({"type":"Table", "columns":columns, "rows":rows, "firstRowAsHeader":true, "showGridLines":false})
}

pub fn render_teams(report: &Report, options: ImageOptions) -> Result<Value, &'static str> {
    let message = preview(report, options)?;
    let single = message.blocks.len() == 1 && message.summary.is_none();
    let mut body = vec![text(&message.title, true)];
    if let Some(summary) = message.summary {
        body.push(text(&summary, false));
    }
    let mut files = Vec::new();
    for block in message.blocks {
        match block {
            Block::Text(value) => body.push(text(&value, false)),
            Block::Records { title, rows, note } => {
                // Don't show an internal dataset key as a second title.
                if !single
                    || !report
                        .views
                        .iter()
                        .any(|v| v.title.is_none() && v.data == title)
                {
                    body.push(text(&title, true));
                }
                body.push(table(&rows));
                if !note.is_empty() {
                    body.push(text(&note, false));
                }
            }
            Block::Metric { label, value } => {
                let mut metric = text(&value, true);
                metric["spacing"] = json!("none");
                metric["inlines"][0]["size"] = json!("large");
                body.extend([text(&label, false), metric]);
            }
            Block::Chart { png, description } => {
                if single && description.starts_with(&format!("{} · ", message.title)) {
                    body.clear();
                }
                let mut item = text(&description, false);
                if png.len() < 1_000_000 {
                    let slot = format!("chart-{}", files.len());
                    item["id"] = json!(slot);
                    files.push(json!({
                        "slot":slot, "filename":format!("{slot}.png"),
                        "content_type":"image/png", "base64":STANDARD.encode(png)
                    }));
                }
                body.push(item);
            }
        }
    }
    if message.omitted > 0 {
        body.push(text(
            &format!("Additional blocks not previewed: {}", message.omitted),
            false,
        ));
    }
    let attachment = json!({
        "contentType":"application/vnd.microsoft.card.adaptive",
        "content":{"type":"AdaptiveCard", "version":"1.5", "body":body}
    });
    if attachment.to_string().len() > 24 * 1024 {
        return Err("Teams card exceeds 24 KiB; reduce the report");
    }
    Ok(json!({"attachment":attachment, "files":files}))
}
