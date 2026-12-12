use super::support::*;

const CLI: &str = env!("CARGO_BIN_EXE_agent-ui-render");

#[test]
fn png_file_and_stdout_have_same_bytes() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let input = temp.path().join("panel.json");
    let output = temp.path().join("nested/chart.png");
    write_v3_payload(&input, false)?;
    let file = Command::new(CLI)
        .args(["render", "png", "--theme", "dark", "--width", "320"])
        .arg(&input)
        .arg(&output)
        .output()?;
    assert!(
        file.status.success(),
        "{}",
        String::from_utf8_lossy(&file.stderr)
    );
    assert!(file.stdout.is_empty());
    let bytes = fs::read(&output)?;
    assert_eq!(&bytes[..8], b"\x89PNG\r\n\x1a\n");
    assert_eq!(&bytes[16..20], &320_u32.to_be_bytes());
    let piped = Command::new(CLI)
        .args([
            "render", "png", "-", "-", "--theme", "dark", "--width", "320",
        ])
        .stdin(fs::File::open(input)?)
        .output()?;
    assert!(piped.status.success());
    assert_eq!(piped.stdout, bytes);
    Ok(())
}

#[test]
fn invalid_input_or_unsupported_view_preserves_output() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let input = temp.path().join("in.json");
    let output = temp.path().join("existing.png");
    fs::write(&output, "previous")?;
    write_v3_payload(&input, true)?;
    for (flag, value, code) in [
        ("--view", "0", 2),
        ("--width", "1025", 2),
        ("--width", "319", 2),
        ("--theme", "url", 2),
        ("--view", "1", 1),
        ("--view", "2", 1),
        ("--view", "3", 1),
    ] {
        let result = Command::new(CLI)
            .args(["render", "png", flag, value])
            .arg(&input)
            .arg(&output)
            .output()?;
        assert_eq!(result.status.code(), Some(code));
        assert!(result.stdout.is_empty());
    }
    fs::write(
        &input,
        r#"{"version":1,"t":"<script>alert(1)</script>","m":[["M",1,"n"]]}"#,
    )?;
    for target in ["discord", "teams", "png"] {
        let result = Command::new(CLI)
            .args(["render", target])
            .arg(&input)
            .arg(&output)
            .output()?;
        assert_eq!(result.status.code(), Some(1));
        assert!(result.stdout.is_empty());
    }
    assert_eq!(fs::read_to_string(output)?, "previous");
    Ok(())
}

#[test]
fn teams_v3_file_and_pipe_are_equivalent_and_preserve_fallbacks()
-> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let input = temp.path().join("in.json");
    let output = temp.path().join("out/card.json");
    write_v3_payload(&input, true)?;
    let file = Command::new(CLI)
        .args(["render", "teams"])
        .arg(&input)
        .arg(&output)
        .output()?;
    assert!(file.status.success() && file.stdout.is_empty());
    let pipe = Command::new(CLI)
        .args(["render", "teams", "-"])
        .stdin(fs::File::open(input)?)
        .output()?;
    assert!(pipe.status.success());
    let json: serde_json::Value = serde_json::from_slice(&pipe.stdout)?;
    assert_eq!(
        json,
        serde_json::from_slice::<serde_json::Value>(&fs::read(output)?)?
    );
    assert_eq!(json["files"], serde_json::json!([]));
    let card = &json["attachment"]["content"];
    assert_eq!(card["type"], "AdaptiveCard");
    let body = card["body"].to_string();
    assert!(body.contains("Overview") && body.contains("Source rows, no chart"));
    assert!(body.contains("Synthetic records"));
    Ok(())
}

#[test]
fn discord_advanced_views_are_labeled_not_drawn() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let input = temp.path().join("in.json");
    write_v3_payload(&input, true)?;
    let output = Command::new(CLI)
        .args(["render", "discord"])
        .arg(&input)
        .output()?;
    assert!(output.status.success());
    let json: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(json["files"], serde_json::json!([]));
    let body = json["payload_json"]["embeds"].to_string();
    assert!(body.contains("Overview") && body.contains("Source rows, no chart"));
    assert!(body.contains("Synthetic records"));
    Ok(())
}
