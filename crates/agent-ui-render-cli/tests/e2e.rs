use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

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
fn renders_html_from_example() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let output = temp.path().join("report.html");
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args([
            "render",
            "html",
            input
                .to_str()
                .ok_or_else(|| io::Error::other("input path should be UTF-8"))?,
            output
                .to_str()
                .ok_or_else(|| io::Error::other("output path should be UTF-8"))?,
        ])
        .status()?;
    assert!(status.success());
    let html = fs::read_to_string(output)?;
    assert!(html.contains("agent-ui-root"));
    assert!(html.contains("Revenue Overview"));
    Ok(())
}

#[test]
fn render_vue_refuses_to_delete_unmanaged_directory() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let renderer_dir = temp.path().join("agent-ui-renderer");
    fs::create_dir(&renderer_dir)?;
    let sentinel = renderer_dir.join("custom.txt");
    fs::write(&sentinel, "keep me")?;
    let wrapper = temp.path().join("Report.vue");
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["render", "vue"])
        .arg(input)
        .arg(&wrapper)
        .output()?;

    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("unmanaged directory"));
    assert_eq!(fs::read_to_string(sentinel)?, "keep me");
    assert!(!wrapper.exists());
    Ok(())
}

#[test]
fn render_vue_force_replaces_unmanaged_directory() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let renderer_dir = temp.path().join("agent-ui-renderer");
    fs::create_dir(&renderer_dir)?;
    fs::write(renderer_dir.join("custom.txt"), "replace me")?;
    let wrapper = temp.path().join("Report.vue");
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["render", "vue"])
        .arg(&input)
        .arg(&wrapper)
        .arg("--force")
        .status()?;

    assert!(status.success());
    assert!(wrapper.is_file());
    assert!(renderer_dir.join("AgentUiRenderer.vue").is_file());
    assert!(renderer_dir.join("components/ReportContent.vue").is_file());
    assert!(
        renderer_dir
            .join("components/ReportNavigation.vue")
            .is_file()
    );
    assert!(renderer_dir.join("components/ReportPanel.vue").is_file());
    assert!(
        renderer_dir
            .join("components/SafeMarkdownContent.vue")
            .is_file()
    );
    assert!(
        renderer_dir
            .join("components/charts/ChartInteractionBar.vue")
            .is_file()
    );
    assert!(
        renderer_dir
            .join("components/charts/ChartTooltip.vue")
            .is_file()
    );
    assert!(
        renderer_dir
            .join("composables/usePanelNavigation.ts")
            .is_file()
    );
    assert!(
        renderer_dir
            .join("composables/useThemeControl.ts")
            .is_file()
    );
    assert!(renderer_dir.join("composables/vega-keyboard.ts").is_file());
    assert!(renderer_dir.join("composables/vega-runtime.ts").is_file());
    assert!(renderer_dir.join("composables/vega-tooltip.ts").is_file());
    assert!(fs::read_to_string(&wrapper)?.contains("VegaLiteChart"));
    assert!(renderer_dir.join(".agent-ui-render-managed").is_file());
    assert!(temp.path().join(".agent-ui-renderer.lock").is_file());
    assert!(!renderer_dir.join("custom.txt").exists());

    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["render", "vue"])
        .arg(&input)
        .arg(&wrapper)
        .status()?;
    assert!(
        status.success(),
        "managed handoff should update without --force"
    );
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
fn theme_tokens_config_is_embedded_in_rendered_html() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let config = temp.path().join("agent-ui-render.config.json");
    fs::write(
        &config,
        r##"{"documentLanguage":"zh-Hant","themeTokens":{"page":"#0b1220","text":"#f9fafb","primary":"#8b5cf6","series1":"#06b6d4"}}"##,
    )?;
    let output = temp.path().join("report.static.html");
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .args(["render", "static-html"])
        .arg(input)
        .arg(&output)
        .status()?;
    assert!(status.success());

    let html = fs::read_to_string(output)?;
    assert!(html.contains("--agent-primary: #8b5cf6;"));
    assert!(html.contains("--agent-series-1: #06b6d4;"));
    assert!(html.contains("background: var(--agent-page);"));
    assert!(html.contains("color: var(--agent-text);"));
    assert!(html.contains("<html lang=\"zh-Hant\">"));
    assert!(html.contains("http-equiv=\"Content-Security-Policy\""));
    Ok(())
}

#[test]
fn unsafe_document_language_config_exits_nonzero() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let config = temp.path().join("agent-ui-render.config.json");
    fs::write(
        &config,
        r#"{"documentLanguage":"en\"><script>alert(1)</script>"}"#,
    )?;
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .arg("validate")
        .arg(input)
        .output()?;

    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("documentLanguage"));
    Ok(())
}

#[test]
fn unsafe_theme_token_config_exits_nonzero() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let config = temp.path().join("agent-ui-render.config.json");
    fs::write(
        &config,
        r##"{"themeTokens":{"primary":"#fff;}</style><script>bad()</script>"}}"##,
    )?;
    let output = temp.path().join("report.static.html");
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .args(["render", "static-html"])
        .arg(input)
        .arg(output)
        .output()?;
    assert!(!output.status.success());
    assert!(String::from_utf8_lossy(&output.stderr).contains("invalid theme token"));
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
fn output_html_size_warning_can_be_enforced() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let config = temp.path().join("agent-ui-render.config.json");
    fs::write(&config, r#"{"limits":{"warnOutputHtmlBytes":1}}"#)?;
    let output = temp.path().join("report.static.html");
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .arg("--warnings-as-errors")
        .args(["render", "static-html"])
        .arg(input)
        .arg(output)
        .status()?;
    assert_eq!(status.code(), Some(3));
    Ok(())
}

#[test]
fn hard_output_html_limit_preserves_existing_file() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let config = temp.path().join("agent-ui-render.config.json");
    fs::write(&config, r#"{"limits":{"maxOutputHtmlBytes":1}}"#)?;
    let output_path = temp.path().join("report.static.html");
    fs::write(&output_path, "existing")?;
    let input = workspace_root()?.join("examples/revenue-overview.input.json");
    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .args(["render", "static-html"])
        .arg(input)
        .arg(&output_path)
        .output()?;

    assert_eq!(output.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&output.stderr).contains("maxOutputHtmlBytes 1"));
    assert_eq!(fs::read_to_string(output_path)?, "existing");
    Ok(())
}

#[test]
fn v3_cli_pipeline_renders_lite_full_static_and_vue_outputs()
-> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let lite_input = temp.path().join("v3-lite.json");
    write_v3_payload(&lite_input, false)?;

    let validate = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("validate")
        .arg(&lite_input)
        .output()?;
    assert!(
        validate.status.success(),
        "v3 validate failed: {}",
        String::from_utf8_lossy(&validate.stderr)
    );

    let normalized_path = temp.path().join("v3.normalized.json");
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("normalize")
        .arg(&lite_input)
        .arg(&normalized_path)
        .status()?;
    assert!(status.success());
    let normalized: serde_json::Value = serde_json::from_slice(&fs::read(&normalized_path)?)?;
    assert_eq!(normalized["schema"], "ui.input.normalized");
    assert_eq!(normalized["version"], 3);
    assert_eq!(normalized["panels"].as_array().map(Vec::len), Some(2));

    let spec_path = temp.path().join("v3.spec.json");
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("plan")
        .arg(&lite_input)
        .arg(&spec_path)
        .status()?;
    assert!(status.success());
    let spec: serde_json::Value = serde_json::from_slice(&fs::read(&spec_path)?)?;
    assert_eq!(spec["schema"], "ui.spec");
    assert_eq!(spec["version"], 3);
    assert_eq!(spec["panels"].as_array().map(Vec::len), Some(2));

    let rich_path = temp.path().join("v3-lite.html");
    let static_path = temp.path().join("v3.static.html");
    let wrapper_path = temp.path().join("Report.vue");
    for (target, output) in [
        ("html", &rich_path),
        ("static-html", &static_path),
        ("vue", &wrapper_path),
    ] {
        let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
            .args(["render", target])
            .arg(&lite_input)
            .arg(output)
            .status()?;
        assert!(status.success(), "v3 render {target} failed");
    }

    let rich = fs::read_to_string(rich_path)?;
    assert!(rich.contains(r#""version":3"#));
    assert!(!rich.contains("External Vega resource blocked"));
    assert!(!rich.contains("'unsafe-eval'"));

    let static_html = fs::read_to_string(static_path)?;
    assert!(static_html.contains("class=\"card report-toc\""));
    assert!(static_html.contains("id=\"panel-overview\""));
    assert!(static_html.contains("id=\"panel-records\""));
    assert_eq!(
        static_html
            .matches("<details class=\"methodology-content\" open>")
            .count(),
        3
    );
    assert_eq!(static_html.matches("<footer class=\"footer\">").count(), 1);
    assert!(!static_html.contains("<script"));
    assert!(static_html.contains("data-theme=\"report-light\""));

    let wrapper = fs::read_to_string(wrapper_path)?;
    assert!(wrapper.contains(r#""version": 3"#));
    assert!(
        temp.path()
            .join("agent-ui-renderer/view-layout.ts")
            .is_file()
    );

    let full_input = temp.path().join("v3-full.json");
    let full_path = temp.path().join("v3-full.html");
    write_v3_payload(&full_input, true)?;
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["render", "html"])
        .arg(&full_input)
        .arg(&full_path)
        .status()?;
    assert!(status.success());
    let full = fs::read_to_string(full_path)?;
    assert!(full.contains("External Vega resource blocked"));
    assert!(full.contains("'unsafe-eval'"));
    Ok(())
}

#[test]
fn v3_theme_control_rejects_non_empty_theme_tokens() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let input = temp.path().join("v3.json");
    write_v3_payload(&input, false)?;
    let config = temp.path().join("config.json");
    fs::write(&config, r##"{"themeTokens":{"primary":"#2563eb"}}"##)?;

    for target in ["html", "static-html", "vue"] {
        let output_path = temp.path().join(format!("conflict-{target}.out"));
        let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
            .arg("--config")
            .arg(&config)
            .args(["render", target])
            .arg(&input)
            .arg(&output_path)
            .output()?;
        assert!(!output.status.success(), "{target} should reject conflict");
        assert!(
            String::from_utf8_lossy(&output.stderr)
                .contains("themeTokens cannot be combined with version 3 themeControl")
        );
        assert!(!output_path.exists());
    }

    let mut fixed: serde_json::Value = serde_json::from_slice(&fs::read(&input)?)?;
    let fixed_object = fixed
        .as_object_mut()
        .ok_or("v3 fixture should be an object")?;
    fixed_object.remove("themeControl");
    fixed_object.insert(
        "theme".to_owned(),
        serde_json::Value::String("executive-clean".to_owned()),
    );
    let fixed_input = temp.path().join("v3-fixed.json");
    fs::write(&fixed_input, serde_json::to_vec_pretty(&fixed)?)?;
    let fixed_output = temp.path().join("v3-fixed.static.html");
    let status = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .args(["render", "static-html"])
        .arg(fixed_input)
        .arg(&fixed_output)
        .status()?;
    assert!(status.success());
    let fixed_html = fs::read_to_string(fixed_output)?;
    assert!(fixed_html.contains("data-theme=\"executive-clean\""));
    assert!(fixed_html.contains("--agent-primary: #2563eb;"));
    Ok(())
}

#[test]
fn v3_hard_output_limit_preserves_existing_file() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let config = temp.path().join("agent-ui-render.config.json");
    fs::write(&config, r#"{"limits":{"maxOutputHtmlBytes":1}}"#)?;
    let input = temp.path().join("v3.json");
    write_v3_payload(&input, false)?;
    let output_path = temp.path().join("v3.static.html");
    fs::write(&output_path, "existing-v3")?;

    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .arg("--config")
        .arg(config)
        .args(["render", "static-html"])
        .arg(input)
        .arg(&output_path)
        .output()?;
    assert_eq!(output.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&output.stderr).contains("maxOutputHtmlBytes 1"));
    assert_eq!(fs::read_to_string(output_path)?, "existing-v3");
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

fn write_v3_payload(path: &Path, advanced: bool) -> Result<(), Box<dyn std::error::Error>> {
    let view = if advanced {
        serde_json::json!([
            "ln",
            0,
            0,
            [1],
            {
                "t": "Synthetic trend",
                "info": "Rows are invented.",
                "span": "full"
            }
        ])
    } else {
        serde_json::json!([
            "b",
            0,
            0,
            [1],
            {
                "t": "Synthetic coverage",
                "info": "Rows are invented.",
                "span": "half"
            }
        ])
    };
    let payload = serde_json::json!({
        "version": 3,
        "t": "Synthetic Fleet Review",
        "themeControl": {
            "light": "report-light",
            "dark": "technical-dark",
            "default": "system"
        },
        "d": [[
            "coverage",
            [["stage", "s"], ["agents", "n"]],
            [["Active", 100], ["Baseline", 64]]
        ]],
        "m": [["Active agents", 100, "n"]],
        "panels": [
            [
                "overview",
                "Overview",
                {
                    "s": "Synthetic aggregate summary.",
                    "info": "Uses invented aggregate values.",
                    "v": [view]
                }
            ],
            [
                "records",
                "Records",
                {
                    "v": [[
                        "r",
                        0,
                        [0, 1],
                        {
                            "t": "Synthetic records",
                            "info": "Rows are invented.",
                            "span": "full"
                        }
                    ]]
                }
            ]
        ]
    });
    fs::write(path, serde_json::to_vec_pretty(&payload)?)?;
    Ok(())
}

fn workspace_root() -> Result<PathBuf, io::Error> {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|path| path.parent())
        .map(PathBuf::from)
        .ok_or_else(|| io::Error::other("workspace root should exist"))
}
