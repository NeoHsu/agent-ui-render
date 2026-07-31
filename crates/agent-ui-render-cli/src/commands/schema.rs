use serde_json::Value;

use crate::{
    cli::{GlobalArgs, SchemaAction, SchemaCommand, SchemaName},
    output::{print_json, write_stdout_line},
};

const COMPACT_SCHEMA: &str = include_str!("../../../../schemas/v1/compact.schema.json");
const COMPACT_V2_SCHEMA: &str = include_str!("../../../../schemas/v2/compact.schema.json");
const COMPACT_V3_SCHEMA: &str = include_str!("../../../../schemas/v3/compact.schema.json");
const NORMALIZED_SCHEMA: &str = include_str!("../../../../schemas/v1/normalized.schema.json");
const NORMALIZED_V2_SCHEMA: &str = include_str!("../../../../schemas/v2/normalized.schema.json");
const NORMALIZED_V3_SCHEMA: &str = include_str!("../../../../schemas/v3/normalized.schema.json");
const SPEC_SCHEMA: &str = include_str!("../../../../schemas/v1/spec.schema.json");
const SPEC_V2_SCHEMA: &str = include_str!("../../../../schemas/v2/spec.schema.json");
const SPEC_V3_SCHEMA: &str = include_str!("../../../../schemas/v3/spec.schema.json");
const CONFIG_SCHEMA: &str = include_str!("../../../../schemas/config.schema.json");
const SKILL_COMPATIBILITY_SCHEMA: &str =
    include_str!("../../../../schemas/skill-compatibility.schema.json");

pub(crate) fn schema(command: &SchemaCommand, global: &GlobalArgs) -> anyhow::Result<()> {
    match command.action {
        SchemaAction::Print { schema } => {
            let source = match schema {
                SchemaName::Compact => COMPACT_SCHEMA,
                SchemaName::CompactV2 => COMPACT_V2_SCHEMA,
                SchemaName::CompactV3 => COMPACT_V3_SCHEMA,
                SchemaName::Normalized => NORMALIZED_SCHEMA,
                SchemaName::NormalizedV2 => NORMALIZED_V2_SCHEMA,
                SchemaName::NormalizedV3 => NORMALIZED_V3_SCHEMA,
                SchemaName::Spec => SPEC_SCHEMA,
                SchemaName::SpecV2 => SPEC_V2_SCHEMA,
                SchemaName::SpecV3 => SPEC_V3_SCHEMA,
                SchemaName::Config => CONFIG_SCHEMA,
                SchemaName::SkillCompatibility => SKILL_COMPATIBILITY_SCHEMA,
            };
            if global.pretty {
                let value: Value = serde_json::from_str(source)?;
                print_json(&value, true)?;
            } else {
                write_stdout_line(source)?;
            }
        }
    }
    Ok(())
}
