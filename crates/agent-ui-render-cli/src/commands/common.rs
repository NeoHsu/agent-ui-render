use std::{
    fs::{self, File},
    io::{self, Read},
    path::Path,
};

use agent_ui_render_core::{
    Finding, FindingLevel, Report, RuntimeConfig, ValidationOptions, ValidationReport,
    normalize_report, validate_normalized_report_with_options, validate_report_with_options,
};
use anyhow::Context;
use serde_json::Value;

use crate::{
    cli::GlobalArgs,
    error::{EXIT_RUNTIME, EXIT_WARNINGS_AS_ERRORS},
    file_io::atomic_write_text,
    output::{print_extra_warnings, print_findings, write_stdout},
};

pub(super) fn validation_options(global: &GlobalArgs) -> anyhow::Result<ValidationOptions> {
    Ok(runtime_config(global)?.apply_to_options(ValidationOptions::default()))
}

pub(super) fn runtime_config(global: &GlobalArgs) -> anyhow::Result<RuntimeConfig> {
    let Some(path) = &global.config else {
        return Ok(RuntimeConfig::default());
    };
    let source = fs::read_to_string(path)
        .with_context(|| format!("failed to read config {}", path.display()))?;
    let config: RuntimeConfig = serde_json::from_str(&source)
        .with_context(|| format!("failed to parse config {}", path.display()))?;
    config
        .validate()
        .with_context(|| format!("invalid config {}", path.display()))?;
    Ok(config)
}

pub(super) fn validated_normalized_payload(
    payload: &Value,
    global: &GlobalArgs,
    options: &ValidationOptions,
) -> anyhow::Result<Report> {
    let initial = validate_report_with_options(payload, options);
    print_findings(&initial, global.output)?;
    exit_if_findings_block(&initial, global);

    let normalized = normalize_report(payload)?;
    print_extra_warnings(&normalized.warnings, global.output)?;
    if global.warnings_as_errors && !normalized.warnings.is_empty() {
        std::process::exit(EXIT_WARNINGS_AS_ERRORS);
    }

    let normalized_value = serde_json::to_value(&normalized.input)?;
    let normalized_validation = validate_normalized_report_with_options(&normalized_value, options);
    print_findings(&normalized_validation, global.output)?;
    exit_if_findings_block(&normalized_validation, global);

    Ok(normalized.input)
}

pub(super) fn exit_if_findings_block(report: &ValidationReport, global: &GlobalArgs) {
    if !report.errors.is_empty() {
        std::process::exit(EXIT_RUNTIME);
    }
    if global.warnings_as_errors && !report.warnings.is_empty() {
        std::process::exit(EXIT_WARNINGS_AS_ERRORS);
    }
}

pub(super) fn read_json(path: &str, max_input_bytes: usize) -> anyhow::Result<Value> {
    let source = if path == "-" {
        read_bounded(io::stdin().lock(), path, max_input_bytes).context("failed to read stdin")?
    } else {
        let metadata = fs::metadata(path).with_context(|| format!("failed to stat {path}"))?;
        ensure_input_size(path, metadata.len(), max_input_bytes)?;
        let file = File::open(path).with_context(|| format!("failed to open {path}"))?;
        read_bounded(file, path, max_input_bytes)
            .with_context(|| format!("failed to read {path}"))?
    };
    serde_json::from_slice(&source).with_context(|| format!("failed to parse JSON from {path}"))
}

fn read_bounded(reader: impl Read, path: &str, max_input_bytes: usize) -> anyhow::Result<Vec<u8>> {
    let read_limit = u64::try_from(max_input_bytes)
        .unwrap_or(u64::MAX)
        .saturating_add(1);
    let mut source = Vec::new();
    reader.take(read_limit).read_to_end(&mut source)?;
    ensure_input_size(
        path,
        u64::try_from(source.len()).unwrap_or(u64::MAX),
        max_input_bytes,
    )?;
    Ok(source)
}

fn ensure_input_size(path: &str, bytes: u64, max_input_bytes: usize) -> anyhow::Result<()> {
    if bytes > u64::try_from(max_input_bytes).unwrap_or(u64::MAX) {
        anyhow::bail!(
            "input {path} is {bytes} bytes, exceeding configured maxInputBytes {max_input_bytes}"
        );
    }
    Ok(())
}

pub(super) fn write_json_or_stdout<T: serde::Serialize>(
    path: Option<&Path>,
    value: &T,
    pretty: bool,
) -> anyhow::Result<()> {
    let output = if pretty {
        serde_json::to_string_pretty(value)?
    } else {
        serde_json::to_string(value)?
    } + "\n";
    if let Some(path) = path {
        atomic_write_text(path, &output)
    } else {
        write_stdout(&output)?;
        Ok(())
    }
}

pub(super) fn warn_if_large_output(
    path: &Path,
    content: &str,
    global: &GlobalArgs,
    options: &ValidationOptions,
) -> anyhow::Result<()> {
    let max = options.limits.warn_output_html_bytes;
    let bytes = content.len();
    if bytes <= max {
        return Ok(());
    }
    let warning = Finding {
        level: FindingLevel::Warning,
        path: path.display().to_string(),
        message: format!("output size {bytes} bytes exceeds warning threshold {max}"),
    };
    print_extra_warnings(&[warning], global.output)?;
    if global.warnings_as_errors {
        std::process::exit(EXIT_WARNINGS_AS_ERRORS);
    }
    Ok(())
}
