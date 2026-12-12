use agent_ui_render_core::{plan_ui_spec, validate_report_with_options};

use crate::{
    cli::{GlobalArgs, InputCommand, IoCommand, OutputFormat},
    output::{print_human_message, print_validation_result},
};

use super::common::{
    exit_if_findings_block, read_json, validated_normalized_payload, validation_options,
    write_json_or_stdout,
};

pub(crate) fn validate(command: &InputCommand, global: &GlobalArgs) -> anyhow::Result<()> {
    let options = validation_options(global)?;
    let payload = read_json(&command.input, options.limits.max_input_bytes)?;
    let report = validate_report_with_options(&payload, &options);
    print_validation_result(&report, global.output)?;
    exit_if_findings_block(&report, global);
    if !global.quiet && global.output == OutputFormat::Human {
        print_human_message("OK: payload is valid")?;
    }
    Ok(())
}

pub(crate) fn validate_chat_form() -> anyhow::Result<()> {
    let form = read_json("-", 64 * 1024)?;
    agent_ui_render_core::validate::validate_chat_form(&form).map_err(anyhow::Error::msg)?;
    write_json_or_stdout(None, &form, false)
}

pub(crate) fn normalize(command: &IoCommand, global: &GlobalArgs) -> anyhow::Result<()> {
    let options = validation_options(global)?;
    let payload = read_json(&command.input, options.limits.max_input_bytes)?;
    let normalized = validated_normalized_payload(&payload, global, &options)?;
    write_json_or_stdout(command.output_path.as_deref(), &normalized, global.pretty)?;
    if let (false, Some(output_path)) = (global.quiet, &command.output_path) {
        print_human_message(&format!(
            "OK: wrote normalized report to {}",
            output_path.display()
        ))?;
    }
    Ok(())
}

pub(crate) fn plan(command: &IoCommand, global: &GlobalArgs) -> anyhow::Result<()> {
    let options = validation_options(global)?;
    let payload = read_json(&command.input, options.limits.max_input_bytes)?;
    let normalized = validated_normalized_payload(&payload, global, &options)?;
    let spec = plan_ui_spec(&normalized);
    write_json_or_stdout(command.output_path.as_deref(), &spec, global.pretty)?;
    if let (false, Some(output_path)) = (global.quiet, &command.output_path) {
        print_human_message(&format!("OK: wrote UI spec to {}", output_path.display()))?;
    }
    Ok(())
}
