pub(super) use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
};

pub(super) fn write_v3_payload(
    path: &Path,
    advanced: bool,
) -> Result<(), Box<dyn std::error::Error>> {
    let view = if advanced {
        serde_json::json!([
            "ln",
            0,
            0,
            [1],
            {
                "t": "Synthetic trend",
                "info": "Rows are invented.",
                "span": "full"
            }
        ])
    } else {
        serde_json::json!([
            "b",
            0,
            0,
            [1],
            {
                "t": "Synthetic coverage",
                "info": "Rows are invented.",
                "span": "half"
            }
        ])
    };
    let payload = serde_json::json!({
        "version": 3,
        "t": "Synthetic Fleet Review",
        "themeControl": {
            "light": "report-light",
            "dark": "technical-dark",
            "default": "system"
        },
        "d": [[
            "coverage",
            [["stage", "s"], ["agents", "n"]],
            [["Active", 100], ["Baseline", 64]]
        ]],
        "m": [["Active agents", 100, "n"]],
        "panels": [
            [
                "overview",
                "Overview",
                {
                    "s": "Synthetic aggregate summary.",
                    "info": "Uses invented aggregate values.",
                    "v": [view]
                }
            ],
            [
                "records",
                "Records",
                {
                    "v": [[
                        "r",
                        0,
                        [0, 1],
                        {
                            "t": "Synthetic records",
                            "info": "Rows are invented.",
                            "span": "full"
                        }
                    ]]
                }
            ]
        ]
    });
    fs::write(path, serde_json::to_vec_pretty(&payload)?)?;
    Ok(())
}

pub(super) fn write_skill_manifest(
    skill_dir: &Path,
    skill_version: &str,
    minimum_cli_version: &str,
    recommended_cli_version: &str,
    input_versions: &[u8],
) -> Result<(), Box<dyn std::error::Error>> {
    fs::write(
        skill_dir.join("SKILL.md"),
        "---\nname: agent-ui-render\n---\n",
    )?;
    let manifest = serde_json::json!({
        "schema": "agent-ui-render.skill-compatibility",
        "version": 1,
        "skillVersion": skill_version,
        "cli": {
            "minimumVersion": minimum_cli_version,
            "recommendedVersion": recommended_cli_version
        },
        "inputVersions": input_versions,
        "requiredSchemas": ["compact", "compact-v2", "compact-v3"]
    });
    fs::write(
        skill_dir.join("compatibility.json"),
        serde_json::to_vec_pretty(&manifest)?,
    )?;
    Ok(())
}

pub(super) fn workspace_root() -> Result<PathBuf, io::Error> {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|path| path.parent())
        .map(PathBuf::from)
        .ok_or_else(|| io::Error::other("workspace root should exist"))
}
