use std::path::PathBuf;

use clap::{Args, Parser, Subcommand, ValueEnum};
use clap_complete::Shell;

#[derive(Debug, Parser)]
#[command(
    name = "agent-ui-render",
    version,
    about = "Zero-install Agent UI renderer"
)]
pub struct Cli {
    #[command(flatten)]
    pub global: GlobalArgs,

    #[command(subcommand)]
    pub command: Command,
}

#[derive(Debug, Args)]
pub struct GlobalArgs {
    /// Machine-readable or human-readable CLI output
    #[arg(short, long, value_enum, global = true, default_value_t = OutputFormat::Human)]
    pub output: OutputFormat,

    /// Treat warnings as errors
    #[arg(long, global = true)]
    pub warnings_as_errors: bool,

    /// Suppress success messages
    #[arg(long, global = true)]
    pub quiet: bool,

    /// Pretty-print JSON command outputs
    #[arg(long, global = true)]
    pub pretty: bool,

    /// Explicit JSON config path for validation/render limits and theme tokens
    #[arg(long, global = true)]
    pub config: Option<PathBuf>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
pub enum OutputFormat {
    Human,
    Json,
}

#[derive(Debug, Subcommand)]
pub enum Command {
    /// Validate an Agent UI input payload
    Validate(InputCommand),
    /// Normalize compact v1/v2/v3 input to schema=ui.input.normalized while preserving its version
    Normalize(IoCommand),
    /// Plan compact v1/v2/v3 input into schema=ui.spec while preserving its version
    Plan(IoCommand),
    // Private, stdin-only bridge for the matching checkout's chat adapters.
    #[command(hide = true)]
    ValidateChatForm,
    /// Render previews and handoff artifacts
    Render(RenderCommand),
    /// Print bundled JSON Schemas
    Schema(SchemaCommand),
    /// Check an installed agent skill against this CLI
    Skill(SkillCommand),
    /// Generate shell completions
    Completion { shell: Shell },
}

#[derive(Debug, Args)]
pub struct InputCommand {
    /// Input JSON path, or '-' for stdin
    pub input: String,
}

#[derive(Debug, Args)]
pub struct IoCommand {
    /// Input JSON path, or '-' for stdin
    pub input: String,
    /// Output path; omitted writes JSON to stdout
    pub output_path: Option<PathBuf>,
}

#[derive(Debug, Args)]
pub struct RenderCommand {
    #[command(subcommand)]
    pub target: RenderTarget,
}

#[derive(Debug, Subcommand)]
pub enum RenderTarget {
    /// Write self-contained browser HTML with embedded Vue client renderer
    Html(RenderFileCommand),
    /// Write no-JS static HTML fallback
    StaticHtml(RenderFileCommand),
    /// Write a single trend or ranking chart as PNG
    Png(PngCommand),
    /// Write a Discord message envelope with inline base64 PNG attachments
    Discord(MessageCommand),
    /// Write a Teams Adaptive Card and separate PNGs for trusted Bot delivery
    Teams(MessageCommand),
    /// Write Vue SFC wrapper plus agent-ui-renderer/ handoff bundle
    Vue(VueRenderCommand),
}

#[derive(Debug, Args)]
pub struct ImageArgs {
    /// Image palette (independent of HTML theme tokens)
    #[arg(long, default_value = "light", value_parser = ["light", "dark"])]
    pub theme: String,
    /// Width in pixels; height follows the chart layout
    #[arg(long, default_value_t = 912, value_parser = clap::value_parser!(u32).range(320..=1024))]
    pub width: u32,
}

#[derive(Debug, Args)]
pub struct PngCommand {
    #[command(flatten)]
    pub file: RenderFileCommand,
    /// One-based view position, global views then each panel's views
    #[arg(long, default_value = "1")]
    pub view: std::num::NonZeroUsize,
    #[command(flatten)]
    pub image: ImageArgs,
}

#[derive(Debug, Args)]
pub struct MessageCommand {
    #[command(flatten)]
    pub io: IoCommand,
    #[command(flatten)]
    pub image: ImageArgs,
}

#[derive(Debug, Args)]
pub struct RenderFileCommand {
    /// Input JSON path, or '-' for stdin
    pub input: String,
    /// Output artifact path
    pub output_path: PathBuf,
}

#[derive(Debug, Args)]
pub struct VueRenderCommand {
    /// Input JSON path, or '-' for stdin
    pub input: String,
    /// Output Vue wrapper path
    pub output_path: PathBuf,
    /// Replace an existing unmanaged agent-ui-renderer path
    #[arg(long)]
    pub force: bool,
}

#[derive(Debug, Args)]
pub struct SchemaCommand {
    #[command(subcommand)]
    pub action: SchemaAction,
}

#[derive(Debug, Subcommand)]
pub enum SchemaAction {
    /// Print one bundled schema
    Print {
        #[arg(value_enum)]
        schema: SchemaName,
    },
}

#[derive(Debug, Clone, Copy, ValueEnum)]
pub enum SchemaName {
    Compact,
    CompactV2,
    CompactV3,
    Normalized,
    NormalizedV2,
    NormalizedV3,
    Spec,
    SpecV2,
    SpecV3,
    Config,
    SkillCompatibility,
}

#[derive(Debug, Args)]
pub struct SkillCommand {
    #[command(subcommand)]
    pub action: SkillAction,
}

#[derive(Debug, Subcommand)]
pub enum SkillAction {
    /// Compare a skill compatibility manifest with this CLI
    Check {
        /// Directory containing SKILL.md and compatibility.json
        #[arg(required_unless_present = "discover")]
        skill_dir: Option<PathBuf>,
        /// Check bounded project and user-level Skill installation paths
        #[arg(long)]
        discover: bool,
    },
}
