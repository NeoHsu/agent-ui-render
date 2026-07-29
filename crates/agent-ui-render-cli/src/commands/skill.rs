mod discovery;

use std::{collections::BTreeSet, fs::File, io::Read, path::Path};

use anyhow::Context;
use semver::Version;
use serde::{Deserialize, Serialize};

use crate::{
    cli::{GlobalArgs, OutputFormat, SkillAction, SkillCommand},
    error::{EXIT_RUNTIME, EXIT_WARNINGS_AS_ERRORS},
    output::{print_human_message, print_json},
};

pub(super) const MANIFEST_FILE: &str = "compatibility.json";
const MANIFEST_SCHEMA: &str = "agent-ui-render.skill-compatibility";
const MANIFEST_VERSION: u8 = 1;
const MAX_MANIFEST_BYTES: u64 = 16 * 1024;
const SUPPORTED_INPUT_VERSIONS: &[u8] = &[1, 2, 3];
const SUPPORTED_SCHEMAS: &[&str] = &["compact", "compact-v2", "compact-v3"];

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SkillCompatibilityManifest {
    schema: String,
    version: u8,
    skill_version: String,
    cli: CliCompatibility,
    input_versions: Vec<u8>,
    required_schemas: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct CliCompatibility {
    minimum_version: String,
    recommended_version: String,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
enum SkillCheckStatus {
    Current,
    SkillOutdated,
    CliUpdateRecommended,
    Incompatible,
    InvalidManifest,
    ManifestMissing,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct SkillCheckReport {
    compatible: bool,
    status: SkillCheckStatus,
    cli_version: String,
    skill_version: Option<String>,
    minimum_cli_version: Option<String>,
    recommended_cli_version: Option<String>,
    input_versions: Vec<u8>,
    required_schemas: Vec<String>,
    manifest_path: String,
    errors: Vec<String>,
    warnings: Vec<String>,
}

pub fn run(command: &SkillCommand, global: &GlobalArgs) -> anyhow::Result<()> {
    let SkillAction::Check {
        skill_dir,
        discover,
    } = &command.action;
    if *discover {
        return discovery::run(skill_dir.as_deref(), global);
    }

    let skill_dir = skill_dir
        .as_deref()
        .context("skill check requires a Skill directory unless --discover is set")?;
    let manifest_path = skill_dir.join(MANIFEST_FILE);
    let report = load_and_evaluate(skill_dir, &manifest_path)?;

    emit_report(&report, global)?;
    if !report.compatible {
        std::process::exit(EXIT_RUNTIME);
    }
    if global.warnings_as_errors && !report.warnings.is_empty() {
        std::process::exit(EXIT_WARNINGS_AS_ERRORS);
    }
    Ok(())
}

pub(super) fn load_and_evaluate(
    skill_dir: &Path,
    manifest_path: &Path,
) -> anyhow::Result<SkillCheckReport> {
    if !skill_dir.join("SKILL.md").is_file() {
        return Ok(failure_report(
            manifest_path,
            SkillCheckStatus::InvalidManifest,
            format!("{} does not contain SKILL.md", skill_dir.display()),
        ));
    }
    if !manifest_path.is_file() {
        return Ok(failure_report(
            manifest_path,
            SkillCheckStatus::ManifestMissing,
            format!(
                "{} is missing; this skill predates compatibility checks or is incomplete. Reinstall the skill from the same release as CLI {}",
                manifest_path.display(),
                env!("CARGO_PKG_VERSION")
            ),
        ));
    }

    let mut source = Vec::new();
    File::open(manifest_path)
        .with_context(|| format!("failed to open {}", manifest_path.display()))?
        .take(MAX_MANIFEST_BYTES + 1)
        .read_to_end(&mut source)
        .with_context(|| format!("failed to read {}", manifest_path.display()))?;
    if u64::try_from(source.len()).unwrap_or(u64::MAX) > MAX_MANIFEST_BYTES {
        return Ok(failure_report(
            manifest_path,
            SkillCheckStatus::InvalidManifest,
            format!(
                "{} exceeds the {} byte compatibility manifest limit",
                manifest_path.display(),
                MAX_MANIFEST_BYTES
            ),
        ));
    }

    let manifest = match serde_json::from_slice::<SkillCompatibilityManifest>(&source) {
        Ok(manifest) => manifest,
        Err(error) => {
            return Ok(failure_report(
                manifest_path,
                SkillCheckStatus::InvalidManifest,
                format!(
                    "failed to parse {} as a compatibility manifest: {error}",
                    manifest_path.display()
                ),
            ));
        }
    };
    Ok(evaluate_manifest(manifest_path, manifest))
}

fn evaluate_manifest(
    manifest_path: &Path,
    manifest: SkillCompatibilityManifest,
) -> SkillCheckReport {
    let cli_version_text = env!("CARGO_PKG_VERSION").to_owned();
    let cli_version = Version::parse(&cli_version_text)
        .expect("Cargo package version must be valid semantic versioning");
    let mut errors = Vec::new();
    let mut warnings = Vec::new();

    if manifest.schema != MANIFEST_SCHEMA {
        errors.push(format!(
            "manifest schema must be {MANIFEST_SCHEMA:?}, got {:?}",
            manifest.schema
        ));
    }
    if manifest.version != MANIFEST_VERSION {
        errors.push(format!(
            "manifest version must be {MANIFEST_VERSION}, got {}",
            manifest.version
        ));
    }

    let skill_version =
        parse_manifest_version("skillVersion", &manifest.skill_version, &mut errors);
    let minimum_version = parse_manifest_version(
        "cli.minimumVersion",
        &manifest.cli.minimum_version,
        &mut errors,
    );
    let recommended_version = parse_manifest_version(
        "cli.recommendedVersion",
        &manifest.cli.recommended_version,
        &mut errors,
    );

    if let (Some(minimum), Some(recommended)) = (&minimum_version, &recommended_version)
        && minimum > recommended
    {
        errors.push(format!(
            "cli.minimumVersion {minimum} must not exceed cli.recommendedVersion {recommended}"
        ));
    }
    if let (Some(skill), Some(recommended)) = (&skill_version, &recommended_version)
        && skill != recommended
    {
        errors.push(format!(
            "skillVersion {skill} must match cli.recommendedVersion {recommended}"
        ));
    }

    validate_capability_list(
        "inputVersions",
        &manifest.input_versions,
        |value| SUPPORTED_INPUT_VERSIONS.contains(value),
        &mut errors,
    );
    validate_capability_list(
        "requiredSchemas",
        &manifest.required_schemas,
        |value| SUPPORTED_SCHEMAS.contains(&value.as_str()),
        &mut errors,
    );

    if let Some(minimum) = &minimum_version
        && cli_version < *minimum
    {
        errors.push(format!(
                "CLI {cli_version} is older than this skill's minimum {minimum}; upgrade the CLI or install a matching older skill"
            ));
    }

    let mut status = SkillCheckStatus::Current;
    if errors.is_empty() {
        if let Some(recommended) = &recommended_version {
            if cli_version > *recommended {
                status = SkillCheckStatus::SkillOutdated;
                warnings.push(format!(
                    "skill {} targets CLI {recommended}, but installed CLI is {cli_version}; reinstall the skill from the CLI {cli_version} release so agents can use its newer capabilities",
                    manifest.skill_version
                ));
            } else if cli_version < *recommended {
                status = SkillCheckStatus::CliUpdateRecommended;
                warnings.push(format!(
                    "CLI {cli_version} satisfies the minimum but is older than this skill's recommended CLI {recommended}; upgrade the CLI to enable every documented capability"
                ));
            }
        }
    } else {
        status = SkillCheckStatus::Incompatible;
    }

    SkillCheckReport {
        compatible: errors.is_empty(),
        status,
        cli_version: cli_version_text,
        skill_version: Some(manifest.skill_version),
        minimum_cli_version: Some(manifest.cli.minimum_version),
        recommended_cli_version: Some(manifest.cli.recommended_version),
        input_versions: manifest.input_versions,
        required_schemas: manifest.required_schemas,
        manifest_path: manifest_path.to_string_lossy().into_owned(),
        errors,
        warnings,
    }
}

fn parse_manifest_version(field: &str, value: &str, errors: &mut Vec<String>) -> Option<Version> {
    match Version::parse(value) {
        Ok(version) => Some(version),
        Err(error) => {
            errors.push(format!(
                "{field} must be valid semantic versioning: {error}"
            ));
            None
        }
    }
}

fn validate_capability_list<T, F>(
    field: &str,
    values: &[T],
    is_supported: F,
    errors: &mut Vec<String>,
) where
    T: Clone + Ord + std::fmt::Display,
    F: Fn(&T) -> bool,
{
    if values.is_empty() {
        errors.push(format!("{field} must not be empty"));
        return;
    }

    let mut seen = BTreeSet::new();
    for value in values {
        if !seen.insert(value.clone()) {
            errors.push(format!("{field} contains duplicate value {value}"));
        }
        if !is_supported(value) {
            errors.push(format!(
                "CLI {} does not provide required {field} capability {value}",
                env!("CARGO_PKG_VERSION")
            ));
        }
    }
}

fn failure_report(
    manifest_path: &Path,
    status: SkillCheckStatus,
    error: String,
) -> SkillCheckReport {
    SkillCheckReport {
        compatible: false,
        status,
        cli_version: env!("CARGO_PKG_VERSION").to_owned(),
        skill_version: None,
        minimum_cli_version: None,
        recommended_cli_version: None,
        input_versions: Vec::new(),
        required_schemas: Vec::new(),
        manifest_path: manifest_path.to_string_lossy().into_owned(),
        errors: vec![error],
        warnings: Vec::new(),
    }
}

fn emit_report(report: &SkillCheckReport, global: &GlobalArgs) -> anyhow::Result<()> {
    if global.output == OutputFormat::Json {
        return print_json(report, global.pretty);
    }
    emit_human_report(report, global)
}

pub(super) fn emit_human_report(
    report: &SkillCheckReport,
    global: &GlobalArgs,
) -> anyhow::Result<()> {
    for error in &report.errors {
        print_human_message(&format!("ERROR: skill compatibility: {error}"))?;
    }
    for warning in &report.warnings {
        print_human_message(&format!("WARNING: skill compatibility: {warning}"))?;
    }
    if report.compatible && !global.quiet {
        let skill_version = report.skill_version.as_deref().unwrap_or("unknown");
        print_human_message(&format!(
            "OK: skill {skill_version} is compatible with CLI {} (input versions {})",
            report.cli_version,
            report
                .input_versions
                .iter()
                .map(u8::to_string)
                .collect::<Vec<_>>()
                .join(", ")
        ))?;
    }
    Ok(())
}
