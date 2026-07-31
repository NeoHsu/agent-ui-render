use super::support::*;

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
            .join("components/charts/CartesianChartFrame.vue")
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
    for model in ["bar", "line", "pie", "scatter", "shared"] {
        assert!(
            renderer_dir
                .join(format!("chart-model/{model}.ts"))
                .is_file(),
            "missing chart-model/{model}.ts from Vue handoff"
        );
    }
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
