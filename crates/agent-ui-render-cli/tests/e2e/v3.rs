use super::support::*;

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
