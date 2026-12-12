//! Standard embeds, not Components V2. The caller owns multipart delivery.
use base64::{Engine, engine::general_purpose::STANDARD};
use serde_json::{Value, json};

use super::{
    ImageOptions,
    messaging::{Block, preview},
};
use crate::domain::Report;

fn literal(text: &str) -> String {
    text.replace('`', "ˋ")
}

fn embed(text: &str) -> Value {
    json!({"description":format!("```\n{}\n```", literal(text))})
}

pub fn render_discord(report: &Report, options: ImageOptions) -> Result<Value, &'static str> {
    let message = preview(report, options)?;
    let mut header = json!({"title": literal(&message.title)});
    if let Some(summary) = message.summary {
        header["description"] = json!(format!("`{}`", literal(&summary)));
    }
    let mut embeds = Vec::new();
    let mut files = Vec::new();
    let mut attachments = Vec::new();
    for block in message.blocks {
        embeds.push(match block {
            Block::Text(text) => embed(&text),
            Block::Records { title, rows, note } => {
                let mut lines = vec![title];
                lines.extend(rows.iter().map(|row| row.join(" | ")));
                if !note.is_empty() { lines.push(note); }
                embed(&lines.join("\n"))
            }
            Block::Metric { label, value } => json!({"fields":[{
                "name":format!("`{}`", literal(&label)), "value":format!("**`{}`**", literal(&value))
            }]}),
            Block::Chart { png, description } => {
                let id = files.len();
                let filename = format!("chart-{id}.png");
                files.push(json!({"id":id, "filename":filename, "content_type":"image/png", "base64":STANDARD.encode(png)}));
                attachments.push(json!({"id":id, "filename":filename, "description":literal(&description)}));
                json!({"image":{"url":format!("attachment://{filename}")}})
            }
        });
    }
    let omitted = message.omitted;
    if omitted > 0 {
        let noun = if omitted == 1 { "block" } else { "blocks" };
        header["footer"] = json!({"text":format!("{omitted} additional {noun} not previewed.")});
    }
    if embeds.len() == 1 && embeds[0].get("image").is_some() {
        header["image"] = embeds.remove(0)["image"].take();
    }
    embeds.insert(0, header);
    Ok(
        json!({"payload_json": {"allowed_mentions":{"parse":[]}, "embeds":embeds, "attachments":attachments}, "files":files}),
    )
}
