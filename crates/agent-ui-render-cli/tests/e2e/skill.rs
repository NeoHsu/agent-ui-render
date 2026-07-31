use super::support::*;

#[test]
fn skill_check_accepts_bundled_manifest_and_machine_output()
-> Result<(), Box<dyn std::error::Error>> {
    let skill_dir = workspace_root()?.join("skills/agent-ui-render");
    let human = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["skill", "check"])
        .arg(&skill_dir)
        .output()?;
    assert!(
        human.status.success(),
        "skill check failed: {}",
        String::from_utf8_lossy(&human.stderr)
    );
    assert!(String::from_utf8_lossy(&human.stderr).contains(&format!(
        "OK: skill {} is compatible with CLI {}",
        env!("CARGO_PKG_VERSION"),
        env!("CARGO_PKG_VERSION")
    )));

    let machine = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "skill", "check"])
        .arg(skill_dir)
        .output()?;
    assert!(machine.status.success());
    assert!(machine.stderr.is_empty());
    let report: serde_json::Value = serde_json::from_slice(&machine.stdout)?;
    assert_eq!(report["compatible"], true);
    assert_eq!(report["status"], "current");
    assert_eq!(report["cliVersion"], env!("CARGO_PKG_VERSION"));
    assert_eq!(report["skillVersion"], env!("CARGO_PKG_VERSION"));
    assert_eq!(report["inputVersions"], serde_json::json!([1, 2, 3]));
    Ok(())
}

#[test]
fn skill_check_reports_legacy_skill_without_manifest() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    fs::write(
        temp.path().join("SKILL.md"),
        "---\nname: agent-ui-render\n---\n",
    )?;

    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["skill", "check"])
        .arg(temp.path())
        .output()?;
    assert_eq!(output.status.code(), Some(1));
    let stderr = String::from_utf8(output.stderr)?;
    assert!(stderr.contains("predates compatibility checks"));
    assert!(stderr.contains("Reinstall the skill from the same release"));
    Ok(())
}

#[test]
fn skill_check_warns_when_skill_is_older_than_cli() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    write_skill_manifest(temp.path(), "0.5.1", "0.5.1", "0.5.1", &[1, 2])?;

    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "--warnings-as-errors", "skill", "check"])
        .arg(temp.path())
        .output()?;
    assert_eq!(output.status.code(), Some(3));
    assert!(output.stderr.is_empty());
    let report: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(report["compatible"], true);
    assert_eq!(report["status"], "skill-outdated");
    assert!(
        report["warnings"][0]
            .as_str()
            .is_some_and(|warning| warning.contains("newer capabilities"))
    );
    Ok(())
}

#[test]
fn skill_check_rejects_skill_that_requires_a_newer_cli() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    write_skill_manifest(temp.path(), "9.0.0", "9.0.0", "9.0.0", &[1, 2, 3, 4])?;

    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "skill", "check"])
        .arg(temp.path())
        .output()?;
    assert_eq!(output.status.code(), Some(1));
    assert!(output.stderr.is_empty());
    let report: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(report["compatible"], false);
    assert_eq!(report["status"], "incompatible");
    let errors = report["errors"]
        .as_array()
        .ok_or("skill compatibility errors should be an array")?;
    assert!(errors.iter().any(|error| {
        error
            .as_str()
            .is_some_and(|message| message.contains("older than this skill's minimum"))
    }));
    assert!(errors.iter().any(|error| {
        error
            .as_str()
            .is_some_and(|message| message.contains("inputVersions capability 4"))
    }));
    Ok(())
}

#[test]
fn skill_check_reports_recommended_cli_update() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let mut future = semver::Version::parse(env!("CARGO_PKG_VERSION"))?;
    future.patch += 1;
    let future = future.to_string();
    write_skill_manifest(
        temp.path(),
        &future,
        env!("CARGO_PKG_VERSION"),
        &future,
        &[1, 2, 3],
    )?;

    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "--warnings-as-errors", "skill", "check"])
        .arg(temp.path())
        .output()?;
    assert_eq!(output.status.code(), Some(3));
    let report: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(report["compatible"], true);
    assert_eq!(report["status"], "cli-update-recommended");
    Ok(())
}

#[test]
fn skill_check_rejects_malformed_and_oversized_manifests() -> Result<(), Box<dyn std::error::Error>>
{
    for (name, source, expected) in [
        (
            "malformed",
            br#"{"schema":"agent-ui-render.skill-compatibility","unexpected":true}"#.to_vec(),
            "failed to parse",
        ),
        (
            "oversized",
            vec![b' '; 16 * 1024 + 1],
            "compatibility manifest limit",
        ),
    ] {
        let temp = tempfile::tempdir()?;
        fs::write(
            temp.path().join("SKILL.md"),
            "---\nname: agent-ui-render\n---\n",
        )?;
        fs::write(temp.path().join("compatibility.json"), source)?;
        let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
            .args(["--output", "json", "skill", "check"])
            .arg(temp.path())
            .output()?;
        assert_eq!(output.status.code(), Some(1), "{name}");
        let report: serde_json::Value = serde_json::from_slice(&output.stdout)?;
        assert_eq!(report["status"], "invalid-manifest", "{name}");
        assert!(
            report["errors"][0]
                .as_str()
                .is_some_and(|message| message.contains(expected)),
            "{name}"
        );
    }
    Ok(())
}

#[test]
fn skill_check_rejects_invalid_manifest_semantics() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let mut future = semver::Version::parse(env!("CARGO_PKG_VERSION"))?;
    future.patch += 1;
    fs::write(
        temp.path().join("SKILL.md"),
        "---\nname: agent-ui-render\n---\n",
    )?;
    let manifest = serde_json::json!({
        "schema": "wrong.schema",
        "version": 2,
        "skillVersion": "0.5.1",
        "cli": {
            "minimumVersion": future.to_string(),
            "recommendedVersion": env!("CARGO_PKG_VERSION")
        },
        "inputVersions": [1, 1, 9],
        "requiredSchemas": ["compact", "compact", "compact-v9"]
    });
    fs::write(
        temp.path().join("compatibility.json"),
        serde_json::to_vec(&manifest)?,
    )?;

    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "skill", "check"])
        .arg(temp.path())
        .output()?;
    assert_eq!(output.status.code(), Some(1));
    let report: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(report["status"], "incompatible");
    assert!(
        report["errors"]
            .as_array()
            .is_some_and(|errors| errors.len() >= 8)
    );
    Ok(())
}

#[test]
fn skill_check_rejects_directory_without_skill_markdown() -> Result<(), Box<dyn std::error::Error>>
{
    let temp = tempfile::tempdir()?;
    fs::write(temp.path().join("compatibility.json"), "{}")?;
    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "skill", "check"])
        .arg(temp.path())
        .output()?;
    assert_eq!(output.status.code(), Some(1));
    let report: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(report["status"], "invalid-manifest");
    assert!(
        report["errors"][0]
            .as_str()
            .is_some_and(|message| message.contains("does not contain SKILL.md"))
    );
    Ok(())
}

#[test]
fn skill_discovery_finds_project_and_home_installations() -> Result<(), Box<dyn std::error::Error>>
{
    let temp = tempfile::tempdir()?;
    let project = temp.path().join("project");
    let current_skill = project.join(".agents/skills/agent-ui-render");
    let home = temp.path().join("home");
    let old_skill = home.join(".pi/agent/skills/agent-ui-render");
    fs::create_dir_all(project.join("nested"))?;
    fs::create_dir_all(&current_skill)?;
    fs::create_dir_all(&old_skill)?;
    write_skill_manifest(
        &current_skill,
        env!("CARGO_PKG_VERSION"),
        "0.6.0",
        env!("CARGO_PKG_VERSION"),
        &[1, 2, 3],
    )?;
    write_skill_manifest(&old_skill, "0.5.1", "0.5.1", "0.5.1", &[1, 2])?;

    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args([
            "--output",
            "json",
            "--warnings-as-errors",
            "skill",
            "check",
            "--discover",
        ])
        .current_dir(project.join("nested"))
        .env("HOME", &home)
        .env("USERPROFILE", &home)
        .env_remove("AGENT_UI_RENDER_SKILL_DIR")
        .output()?;
    assert_eq!(output.status.code(), Some(3));
    let report: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(report["compatible"], true);
    assert_eq!(report["status"], "attention-required");
    assert_eq!(report["skillCount"], 2);
    assert_eq!(report["warningCount"], 1);
    Ok(())
}

#[test]
fn skill_discovery_accepts_environment_skill_file_path() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let project = temp.path().join("project");
    let home = temp.path().join("home");
    let custom = temp.path().join("custom-skill");
    fs::create_dir_all(&project)?;
    fs::create_dir_all(&home)?;
    fs::create_dir_all(&custom)?;
    write_skill_manifest(
        &custom,
        env!("CARGO_PKG_VERSION"),
        "0.6.0",
        env!("CARGO_PKG_VERSION"),
        &[1, 2, 3],
    )?;

    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "skill", "check", "--discover"])
        .current_dir(project)
        .env("HOME", home)
        .env_remove("USERPROFILE")
        .env(
            "AGENT_UI_RENDER_SKILL_DIR",
            custom.join("SKILL.md").as_os_str(),
        )
        .output()?;
    assert!(output.status.success());
    let report: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(report["status"], "current");
    assert_eq!(report["skillCount"], 1);
    Ok(())
}

#[test]
fn skill_discovery_fails_when_no_installation_is_found() -> Result<(), Box<dyn std::error::Error>> {
    let temp = tempfile::tempdir()?;
    let project = temp.path().join("project");
    let home = temp.path().join("home");
    fs::create_dir_all(&project)?;
    fs::create_dir_all(&home)?;

    let output = Command::new(env!("CARGO_BIN_EXE_agent-ui-render"))
        .args(["--output", "json", "skill", "check", "--discover"])
        .current_dir(project)
        .env("HOME", home)
        .env_remove("USERPROFILE")
        .env_remove("AGENT_UI_RENDER_SKILL_DIR")
        .output()?;
    assert_eq!(output.status.code(), Some(1));
    let report: serde_json::Value = serde_json::from_slice(&output.stdout)?;
    assert_eq!(report["compatible"], false);
    assert_eq!(report["status"], "not-found");
    assert_eq!(report["skillCount"], 0);
    Ok(())
}
