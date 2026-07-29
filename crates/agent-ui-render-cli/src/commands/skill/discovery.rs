use std::{
    collections::BTreeSet,
    env,
    path::{Path, PathBuf},
};

use serde::Serialize;

use super::{MANIFEST_FILE, SkillCheckReport, emit_human_report, load_and_evaluate};
use crate::{
    cli::{GlobalArgs, OutputFormat},
    error::{EXIT_RUNTIME, EXIT_WARNINGS_AS_ERRORS},
    output::{print_human_message, print_json},
};

const PROJECT_SKILL_DIRS: &[&[&str]] = &[
    &["skills", "agent-ui-render"],
    &[".agents", "skills", "agent-ui-render"],
    &[".claude", "skills", "agent-ui-render"],
    &[".codex", "skills", "agent-ui-render"],
    &[".cursor", "skills", "agent-ui-render"],
    &[".github", "skills", "agent-ui-render"],
    &[".pi", "skills", "agent-ui-render"],
];
const HOME_SKILL_DIRS: &[&[&str]] = &[
    &[".agents", "skills", "agent-ui-render"],
    &[".claude", "skills", "agent-ui-render"],
    &[".codex", "skills", "agent-ui-render"],
    &[".cursor", "skills", "agent-ui-render"],
    &[".pi", "agent", "skills", "agent-ui-render"],
];
const MAX_ANCESTORS: usize = 12;

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
enum DiscoveryStatus {
    Current,
    AttentionRequired,
    Incompatible,
    NotFound,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SkillDiscoveryReport {
    compatible: bool,
    status: DiscoveryStatus,
    cli_version: String,
    skill_count: usize,
    error_count: usize,
    warning_count: usize,
    skills: Vec<SkillCheckReport>,
    errors: Vec<String>,
}

pub(super) fn run(explicit_skill_dir: Option<&Path>, global: &GlobalArgs) -> anyhow::Result<()> {
    let candidates = discover_candidates(explicit_skill_dir)?;
    let mut reports = Vec::with_capacity(candidates.len());
    for skill_dir in &candidates {
        reports.push(load_and_evaluate(
            skill_dir,
            &skill_dir.join(MANIFEST_FILE),
        )?);
    }

    let error_count = reports.iter().map(|report| report.errors.len()).sum();
    let warning_count = reports.iter().map(|report| report.warnings.len()).sum();
    let mut errors = Vec::new();
    if reports.is_empty() {
        errors.push(
            "no agent-ui-render Skill installation found; pass a Skill directory or set AGENT_UI_RENDER_SKILL_DIR"
                .to_owned(),
        );
    }
    let compatible = errors.is_empty() && error_count == 0;
    let status = if reports.is_empty() {
        DiscoveryStatus::NotFound
    } else if !compatible {
        DiscoveryStatus::Incompatible
    } else if warning_count > 0 {
        DiscoveryStatus::AttentionRequired
    } else {
        DiscoveryStatus::Current
    };
    let report = SkillDiscoveryReport {
        compatible,
        status,
        cli_version: env!("CARGO_PKG_VERSION").to_owned(),
        skill_count: reports.len(),
        error_count,
        warning_count,
        skills: reports,
        errors,
    };

    emit_discovery_report(&report, global)?;
    if !report.compatible {
        std::process::exit(EXIT_RUNTIME);
    }
    if global.warnings_as_errors && report.warning_count > 0 {
        std::process::exit(EXIT_WARNINGS_AS_ERRORS);
    }
    Ok(())
}

fn discover_candidates(explicit_skill_dir: Option<&Path>) -> anyhow::Result<Vec<PathBuf>> {
    let mut candidates = CandidateSet::default();
    if let Some(path) = explicit_skill_dir {
        candidates.add(path.to_path_buf(), true);
    }

    if let Some(paths) = env::var_os("AGENT_UI_RENDER_SKILL_DIR") {
        for path in env::split_paths(&paths) {
            candidates.add(path, true);
        }
    }

    let current_dir = env::current_dir()?;
    for ancestor in current_dir.ancestors().take(MAX_ANCESTORS) {
        for segments in PROJECT_SKILL_DIRS {
            candidates.add(join_segments(ancestor, segments), false);
        }
    }

    if let Some(home) = env::var_os("HOME").or_else(|| env::var_os("USERPROFILE")) {
        let home = PathBuf::from(home);
        for segments in HOME_SKILL_DIRS {
            candidates.add(join_segments(&home, segments), false);
        }
    }

    Ok(candidates.paths)
}

#[derive(Default)]
struct CandidateSet {
    paths: Vec<PathBuf>,
    canonical_paths: BTreeSet<PathBuf>,
}

impl CandidateSet {
    fn add(&mut self, path: PathBuf, explicit: bool) {
        let path = normalize_skill_dir(path);
        if !explicit && !path.join("SKILL.md").is_file() {
            return;
        }
        let identity = path.canonicalize().unwrap_or_else(|_| path.clone());
        if self.canonical_paths.insert(identity) {
            self.paths.push(path);
        }
    }
}

fn normalize_skill_dir(path: PathBuf) -> PathBuf {
    if path.file_name().is_some_and(|name| name == "SKILL.md") {
        return path.parent().unwrap_or(Path::new(".")).to_path_buf();
    }
    path
}

fn join_segments(root: &Path, segments: &[&str]) -> PathBuf {
    segments
        .iter()
        .fold(root.to_path_buf(), |path, segment| path.join(segment))
}

fn emit_discovery_report(report: &SkillDiscoveryReport, global: &GlobalArgs) -> anyhow::Result<()> {
    if global.output == OutputFormat::Json {
        return print_json(report, global.pretty);
    }

    for error in &report.errors {
        print_human_message(&format!("ERROR: skill discovery: {error}"))?;
    }
    for skill in &report.skills {
        emit_human_report(skill, global)?;
    }
    if report.compatible && !global.quiet {
        print_human_message(&format!(
            "OK: checked {} installed agent-ui-render Skill path(s)",
            report.skill_count
        ))?;
    }
    Ok(())
}
