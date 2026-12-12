mod cli;
mod commands;
mod error;
mod file_io;
mod output;

use agent_ui_render_core::render::{render_discord, render_teams};
use clap::{CommandFactory, Parser};
use cli::{Cli, Command, RenderTarget};
use error::{classify_exit_code, exit_with, is_broken_pipe};
use output::write_stdout_bytes;

fn main() {
    let cli = Cli::parse();
    let output = cli.global.output;

    let result = match &cli.command {
        Command::Validate(command) => commands::validate(command, &cli.global),
        Command::Normalize(command) => commands::normalize(command, &cli.global),
        Command::Plan(command) => commands::plan(command, &cli.global),
        Command::ValidateChatForm => commands::validate_chat_form(),
        Command::Render(command) => match &command.target {
            RenderTarget::Html(command) => commands::render_html(command, &cli.global),
            RenderTarget::StaticHtml(command) => commands::render_static_html(command, &cli.global),
            RenderTarget::Png(command) => commands::render_png(command, &cli.global),
            RenderTarget::Discord(command) => {
                commands::render_message(command, &cli.global, render_discord)
            }
            RenderTarget::Teams(command) => {
                commands::render_message(command, &cli.global, render_teams)
            }
            RenderTarget::Vue(command) => commands::render_vue(command, &cli.global),
        },
        Command::Schema(command) => commands::schema(command, &cli.global),
        Command::Skill(command) => commands::skill::run(command, &cli.global),
        Command::Completion { shell } => {
            let mut command = Cli::command();
            let name = command.get_name().to_owned();
            let mut completion = Vec::new();
            clap_complete::generate(*shell, &mut command, name, &mut completion);
            write_stdout_bytes(&completion).map_err(Into::into)
        }
    };

    if let Err(error) = result {
        if is_broken_pipe(&error) {
            return;
        }
        let code = classify_exit_code(&error);
        exit_with(error, output, code);
    }
}
