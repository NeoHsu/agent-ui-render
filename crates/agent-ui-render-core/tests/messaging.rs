use std::{io::Cursor, num::NonZeroUsize};

use agent_ui_render_core::{
    normalize_report,
    render::{ImageOptions, render_discord, render_png, render_teams},
};
use serde_json::json;

#[test]
fn rendered_pixels_on_both_sides_of_the_same_axis() {
    let input = json!({"version":1,"t":"Sales change","d":[["d",[["k","s"],["value","n"]],[["b",-5],["a",35],["c",0]]]],"v":[["b",0,0,[1]]]});
    let report = normalize_report(&input).unwrap().input;
    let options = ImageOptions {
        width: 400,
        dark: true,
    };
    let bytes = render_png(&report, NonZeroUsize::MIN, options).unwrap();
    let mut reader = png::Decoder::new(Cursor::new(bytes)).read_info().unwrap();
    let mut pixels = vec![0; reader.output_buffer_size().unwrap()];
    let info = reader.next_frame(&mut pixels).unwrap();
    assert_eq!((info.width, info.height), (400, 181));
    let rgb = |x: usize, y: usize| &pixels[(y * 400 + x) * 3..][..3];
    // -5..35 places zero at x=132; zero row has no bar.
    let paper = rgb(0, 0);
    assert_ne!(rgb(132, 120), paper);
    assert_eq!(rgb(120, 89), paper);
    assert_eq!(rgb(160, 89), [67, 216, 196]);
    assert_eq!(rgb(120, 120), paper);
    assert_eq!(rgb(160, 120), paper);
    assert_eq!(rgb(120, 151), [255, 134, 116]);
    assert_eq!(rgb(160, 151), paper);
}

#[test]
fn long_series_is_sampled_not_rounded_before_plotting() {
    let rows = (0..80)
        .map(|i| {
            json!([
                format!("Month {i}"),
                if i == 55 {
                    230000.0
                } else {
                    100000.0 + f64::from(i).sin() * 25000.0
                }
            ])
        })
        .collect::<Vec<_>>();
    let input = json!({"version":1,"d":[["d",[["k","s"],["n","n"]],rows]],"v":[["t",0,0,[1]]]});
    let report = normalize_report(&input).unwrap().input;
    let image = render_discord(
        &report,
        ImageOptions {
            width: 320,
            dark: false,
        },
    )
    .unwrap();
    let alt = image["payload_json"]["attachments"][0]["description"]
        .as_str()
        .unwrap();
    assert!(alt.contains("Sample 24 / 80") && alt.contains("Month 79"));
    assert_eq!(
        image["payload_json"]["embeds"][0]["image"]["url"],
        "attachment://chart-0.png"
    );
}

#[test]
fn native_preview_has_bounded_content_and_only_requested_columns() {
    let input = json!({"version":1,"t":"@everyone","d":[["d",[["k","s"],["n","n"],["private","s"]],[["a",42,"hidden"]]]],"v":[["r",0,[0,1]]]});
    let mut report = normalize_report(&input).unwrap().input;
    report.insights = vec!["```@everyone".repeat(200); 4];
    report.assumptions = vec!["outside preview".into()];
    let preview = render_discord(
        &report,
        ImageOptions {
            width: 456,
            dark: false,
        },
    )
    .unwrap();
    let message = &preview["payload_json"];
    let text = message.to_string();
    assert_eq!(message["allowed_mentions"]["parse"], json!([]));
    assert_eq!(preview["files"], json!([]));
    assert!(text.contains("a | 42") && text.contains("1 additional block not previewed"));
    assert!(
        !text.contains("hidden") && !text.contains("outside preview") && !text.contains("```@")
    );
    assert!(text.encode_utf16().count() < 6000);

    let teams = render_teams(
        &report,
        ImageOptions {
            width: 456,
            dark: false,
        },
    )
    .unwrap();
    let card = &teams["attachment"]["content"];
    assert_eq!(teams["files"], json!([]));
    let table = card["body"]
        .as_array()
        .unwrap()
        .iter()
        .find(|item| item["type"] == "Table")
        .unwrap();
    let cells = &table["rows"][1]["cells"];
    assert_eq!(cells[0]["items"][0]["inlines"][0]["text"], "a");
    assert_eq!(cells[1]["items"][0]["inlines"][0]["text"], "42");
    let text = card.to_string();
    assert!(text.contains("Additional blocks not previewed: 1"));
    assert!(!text.contains("hidden") && !text.contains("outside preview"));
}

#[test]
fn teams_uses_real_png_slots_without_authored_image_urls() {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let input = json!({"version":1,"t":"Report","m":[["Cost",5,"cur","USD"]],"d":[["d",[["k","s"],["n","n"]],[["a",-2],["b",1]]]],"v":[["b",0,0,[1]]]});
    let r = normalize_report(&input).unwrap().input;
    let options = ImageOptions {
        width: 375,
        dark: true,
    };
    let message = render_teams(&r, options).unwrap();
    let card = &message["attachment"]["content"];
    assert_eq!(card["version"], "1.5");
    assert!(card.to_string().contains("5 USD"));
    assert!(!card.to_string().contains("\"url\""));
    let file = &message["files"][0];
    let block = &card["body"][3];
    assert_eq!(block["id"], "chart-0");
    assert_eq!(file["slot"], block["id"]);
    assert!(block.to_string().contains("b: +1 | a: -2"));
    assert_eq!(
        STANDARD.decode(file["base64"].as_str().unwrap()).unwrap(),
        render_png(&r, NonZeroUsize::MIN, options).unwrap()
    );
    assert!(
        render_teams(
            &r,
            ImageOptions {
                width: 1025,
                dark: false
            }
        )
        .is_err()
    );
}
