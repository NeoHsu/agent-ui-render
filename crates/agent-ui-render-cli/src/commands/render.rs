use std::path::Path;

use agent_ui_render_core::{
    Report, RuntimeConfig, ValidationOptions,
    render::{
        self, ImageOptions,
        render_static_html_with_theme_tokens_and_language as render_static_html_document,
        render_vue_html_shell_with_theme_tokens_and_language, render_vue_wrapper_with_theme_tokens,
        vue_handoff_files,
    },
};

use crate::{
    cli::{GlobalArgs, ImageArgs, MessageCommand, PngCommand, RenderFileCommand, VueRenderCommand},
    file_io::{atomic_write_bytes, atomic_write_text, replace_vue_handoff},
    output::{print_human_message, write_stdout_bytes},
};

use super::common::{
    read_json, runtime_config, validated_normalized_payload, warn_if_large_output,
    write_json_or_stdout,
};

pub(crate) fn render_html(command: &RenderFileCommand, global: &GlobalArgs) -> anyhow::Result<()> {
    render_document(command, global, "Vue client HTML", |report, config| {
        render_vue_html_shell_with_theme_tokens_and_language(
            report,
            &config.theme_tokens,
            config.document_language(),
        )
    })
}

pub(crate) fn render_static_html(
    command: &RenderFileCommand,
    global: &GlobalArgs,
) -> anyhow::Result<()> {
    render_document(command, global, "static HTML", |report, config| {
        render_static_html_document(report, &config.theme_tokens, config.document_language())
    })
}

fn image_options(args: &ImageArgs) -> ImageOptions {
    ImageOptions {
        width: args.width,
        dark: args.theme == "dark",
    }
}

pub(crate) fn render_png(command: &PngCommand, global: &GlobalArgs) -> anyhow::Result<()> {
    let (report, _, _) = validated_render_input(&command.file.input, global)?;
    let bytes = render::render_png(&report, command.view, image_options(&command.image))
        .map_err(anyhow::Error::msg)?;
    let path = &command.file.output_path;
    if path == Path::new("-") {
        write_stdout_bytes(&bytes)?;
    } else {
        atomic_write_bytes(path, &bytes)?;
        if !global.quiet {
            print_human_message(&format!("OK: wrote PNG to {}", path.display()))?;
        }
    }
    Ok(())
}

pub(crate) fn render_message(
    command: &MessageCommand,
    global: &GlobalArgs,
    render: fn(&Report, ImageOptions) -> Result<serde_json::Value, &'static str>,
) -> anyhow::Result<()> {
    let (report, _, _) = validated_render_input(&command.io.input, global)?;
    let message = render(&report, image_options(&command.image)).map_err(anyhow::Error::msg)?;
    write_json_or_stdout(command.io.output_path.as_deref(), &message, global.pretty)
}

pub(crate) fn render_vue(command: &VueRenderCommand, global: &GlobalArgs) -> anyhow::Result<()> {
    let (normalized, config, _) = validated_render_input(&command.input, global)?;
    let wrapper = render_vue_wrapper_with_theme_tokens(&normalized, &config.theme_tokens);
    let renderer_dir = replace_vue_handoff(
        &command.output_path,
        &wrapper,
        vue_handoff_files(),
        command.force,
    )?;
    if !global.quiet {
        print_human_message(&format!(
            "OK: wrote {} and {}",
            command.output_path.display(),
            renderer_dir.display()
        ))?;
    }
    Ok(())
}

fn render_document(
    command: &RenderFileCommand,
    global: &GlobalArgs,
    output_label: &str,
    render: impl FnOnce(&Report, &RuntimeConfig) -> String,
) -> anyhow::Result<()> {
    let (normalized, config, options) = validated_render_input(&command.input, global)?;
    let document = render(&normalized, &config);
    ensure_output_size(&command.output_path, &document, &options)?;
    warn_if_large_output(&command.output_path, &document, global, &options)?;
    atomic_write_text(&command.output_path, &document)?;
    if !global.quiet {
        print_human_message(&format!(
            "OK: wrote {output_label} to {}",
            command.output_path.display()
        ))?;
    }
    Ok(())
}

fn validated_render_input(
    input: &str,
    global: &GlobalArgs,
) -> anyhow::Result<(Report, RuntimeConfig, ValidationOptions)> {
    let config = runtime_config(global)?;
    let options = config
        .clone()
        .apply_to_options(ValidationOptions::default());
    let payload = read_json(input, options.limits.max_input_bytes)?;
    let normalized = validated_normalized_payload(&payload, global, &options)?;
    ensure_render_configuration(&normalized, &config)?;
    Ok((normalized, config, options))
}

fn ensure_render_configuration(input: &Report, config: &RuntimeConfig) -> anyhow::Result<()> {
    if input.version == 3 && input.theme_control.is_some() && !config.theme_tokens.is_empty() {
        anyhow::bail!(
            "themeTokens cannot be combined with version 3 themeControl; remove themeTokens or use a fixed payload theme"
        );
    }
    Ok(())
}

fn ensure_output_size(
    path: &Path,
    content: &str,
    options: &ValidationOptions,
) -> anyhow::Result<()> {
    let bytes = content.len();
    let max = options.limits.max_output_html_bytes;
    if bytes > max {
        anyhow::bail!(
            "output {} is {bytes} bytes, exceeding configured maxOutputHtmlBytes {max}",
            path.display()
        );
    }
    Ok(())
}
