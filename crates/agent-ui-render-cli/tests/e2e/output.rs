use super::support::*;

#[test]
fn closed_stdout_pipe_exits_successfully() -> Result<(), Box<dyn std::error::Error>> {
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let payload = fs::read(input)?;
    let mut child = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["normalize", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()?;

    drop(child.stdout.take());
    let mut stdin = child
        .stdin
        .take()
        .ok_or_else(|| io::Error::other("child stdin should be piped"))?;
    stdin.write_all(&payload)?;
    drop(stdin);

    let output = child.wait_with_output()?;
    assert!(
        output.status.success(),
        "broken pipe should exit successfully: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(output.stderr.is_empty());
    Ok(())
}

#[test]
fn human_errors_escape_terminal_controls() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let malicious_config = temp.path().join("missing\u{1b}[31m\rFORGED.json");
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(malicious_config)
        .arg("validate")
        .arg(input)
        .output()?;

    assert!(!output.status.success());
    let stderr = String::from_utf8(output.stderr)?;
    assert!(!stderr.contains('\u{1b}'));
    assert!(!stderr.contains('\r'));
    assert!(stderr.contains(r"\u{1b}"));
    assert!(stderr.contains(r"\rFORGED"));
    Ok(())
}

#[test]
fn invalid_payload_exits_nonzero() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let input = temp.path().join("bad.json");
    fs::write(&input, r#"{"version":1,"t":"<script>bad()</script>"}"#)?;
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("validate")
        .arg(input)
        .status()?;
    assert!(!status.success());
    Ok(())
}

#[test]
fn valid_payload_json_output_is_one_document_on_stdout() -> Result<(), Box<dyn std::error::Error>> {
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "validate"])
        .arg(input)
        .output()?;

    assert!(output.status.success());
    assert!(
        output.stderr.is_empty(),
        "expected empty stderr, got: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let value: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(value["valid"], true);
    assert_eq!(value["errors"], serde_json::json!([]));
    assert_eq!(value["warnings"], serde_json::json!([]));
    Ok(())
}

#[test]
fn invalid_payload_json_output_is_one_document_on_stdout() -> Result<(), Box<dyn std::error::Error>>
{
    let temp = tempfile::tempdir()?;
    let input = temp.path().join("bad.json");
    fs::write(&input, r#"{"version":1,"t":"<script>bad()</script>"}"#)?;
    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "validate"])
        .arg(input)
        .output()?;

    assert_eq!(output.status.code(), Some(1));
    assert!(
        output.stderr.is_empty(),
        "expected empty stderr, got: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    let value: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(value["valid"], false);
    let errors = value["errors"]
        .as_array()
        .ok_or("validation errors should be an array")?;
    assert!(!errors.is_empty());
    Ok(())
}

#[test]
fn config_limits_are_enforced() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let config = temp.path().join("agent-ui-render.config.json");
    fs::write(&config, r#"{"limits":{"maxRowsPerDataset":1}}"#)?;
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .arg("validate")
        .arg(input)
        .status()?;
    assert!(!status.success());
    Ok(())
}

#[test]
fn max_input_bytes_is_enforced_before_parse() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let config = temp.path().join("agent-ui-render.config.json");
    fs::write(&config, r#"{"limits":{"maxInputBytes":10}}"#)?;
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .arg("validate")
        .arg(input)
        .status()?;
    assert!(!status.success());
    Ok(())
}

#[test]
fn max_input_bytes_bounds_stdin_reads() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let config = temp.path().join("agent-ui-render.config.json");
    fs::write(&config, r#"{"limits":{"maxInputBytes":10}}"#)?;
    let mut child = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .args(["validate", "-"])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()?;
    child
        .stdin
        .take()
        .ok_or("stdin should be piped")?
        .write_all(br#"{"version":1,"t":"payload larger than ten bytes"}"#)?;
    let output = child.wait_with_output()?;

    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("maxInputBytes 10"));
    Ok(())
}

#[test]
fn schema_print_outputs_valid_json() -> Result<(), Box<dyn std::error::Error>> {
    for schema in [
        "compact",
        "compact-v2",
        "compact-v3",
        "normalized",
        "normalized-v2",
        "normalized-v3",
        "spec",
        "spec-v2",
        "spec-v3",
        "config",
        "skill-compatibility",
    ] {
        let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
            .args(["schema", "print", schema])
            .output()?;
        assert!(
            output.status.success(),
            "schema print {schema} failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        let value: serde_json::Value = serde_json::from_slice(&output.stdout)?;
        assert_eq!(
            value["$schema"],
            "https://json-schema.org/draft/2020-12/schema"
        );
    }
    Ok(())
}

#[test]
fn help_describes_version_preserving_v1_v2_and_v3_pipeline()
-> Result<(), Box<dyn std::error::Error>> {
    for (command, expected) in [
        (
            "normalize",
            "Normalize compact v1/v2/v3 input to schema=ui.input.normalized while preserving its version",
        ),
        (
            "plan",
            "Plan compact v1/v2/v3 input into schema=ui.spec while preserving its version",
        ),
    ] {
        let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
            .args([command, "--help"])
            .output()?;
        assert!(output.status.success());
        let help = String::from_utf8(output.stdout)?
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        assert!(help.contains(expected), "unexpected {command} help: {help}");
        assert!(!help.contains("version=1"), "stale {command} help: {help}");
    }
    Ok(())
}
