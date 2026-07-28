mod codes;
mod content;
mod datasets;
mod views;

use serde_json::{Map, Value};

use crate::{
    diagnostic::{Finding, FindingLevel},
    domain::{
        self, Alert, Column, Dataset, MarkdownSection, Metric, Report, ReportPanel, ThemeControl,
        ViewIntent,
    },
};

use self::{
    content::{
        normalize_compact_alerts, normalize_compact_markdown, normalize_compact_metrics,
        normalize_compact_string_list,
    },
    datasets::{normalize_compact_dataset, read_dictionaries},
    views::normalize_compact_views,
};

pub use codes::{
    ALERT_CODE_CRITICAL, ALERT_CODE_ERROR, ALERT_CODE_INFO, ALERT_CODE_SUCCESS, ALERT_CODE_WARNING,
    ALERT_LEVEL_CODES, BASE_TYPE_CODES, DELTA_FORMAT_CODES, MEASURE_VIEW_CODES, SIMPLE_VIEW_CODES,
    TOP_LEVEL_KEYS, TYPE_CODE_BOOLEAN, TYPE_CODE_CURRENCY, TYPE_CODE_DATE, TYPE_CODE_DATETIME,
    TYPE_CODE_DICT_PREFIX, TYPE_CODE_NUMBER, TYPE_CODE_PERCENT, TYPE_CODE_STRING, VERSION,
    VIEW_CODE_COMPARISON, VIEW_CODE_COMPOSITION, VIEW_CODE_DISTRIBUTION, VIEW_CODE_OVERVIEW,
    VIEW_CODE_RECORDS, VIEW_CODE_RELATIONSHIP, VIEW_CODE_TREND, VIEW_CODES, is_alert_level_code,
    is_base_or_dict_type_code, is_measure_view_code, is_simple_view_code, is_view_code,
    normalize_alert_level, normalize_metric_format, normalize_type_code, view_intent_for_code,
};

#[derive(Debug, Clone)]
pub(crate) struct CompactColumnMeta {
    pub(crate) key: String,
    pub(crate) type_code: String,
}

#[derive(Debug, Clone)]
pub(crate) struct CompactDatasetMeta {
    pub(crate) id: String,
    pub(crate) columns: Vec<CompactColumnMeta>,
    pub(crate) materialized: bool,
}

#[derive(Debug, Clone, Default)]
struct NormalizedContent {
    metrics: Vec<Metric>,
    insights: Vec<String>,
    markdown: Vec<MarkdownSection>,
    views: Vec<ViewIntent>,
    alerts: Vec<Alert>,
    assumptions: Vec<String>,
}

#[must_use]
pub fn normalize_compact_report(value: &Value) -> (Report, Vec<Finding>) {
    let mut input = Report::default();
    let Some(object) = value.as_object() else {
        return (
            input,
            vec![Finding {
                level: FindingLevel::Warning,
                path: "$".to_owned(),
                message: "top-level value must be an object".to_owned(),
            }],
        );
    };

    input.version = object
        .get("version")
        .and_then(Value::as_u64)
        .and_then(|version| u32::try_from(version).ok())
        .unwrap_or(domain::FORMAT_VERSION);
    input.title = optional_text(object, "t");
    input.summary = optional_text(object, "s");
    input.theme = object
        .get("theme")
        .and_then(Value::as_str)
        .filter(|item| is_theme(item))
        .map(ToOwned::to_owned);
    input.theme_control = (input.version == domain::FORMAT_VERSION_V3)
        .then(|| normalize_theme_control(object.get("themeControl")))
        .flatten();
    input.density = object
        .get("density")
        .and_then(Value::as_str)
        .filter(|item| is_density(item))
        .map(ToOwned::to_owned);
    input.emphasis = object
        .get("emphasis")
        .and_then(Value::as_str)
        .filter(|item| is_emphasis(item))
        .map(ToOwned::to_owned);

    let dictionaries = read_dictionaries(object.get("dict"));
    let mut warnings = Vec::new();
    let mut ref_alerts = Vec::new();
    let mut dataset_metas = Vec::<CompactDatasetMeta>::new();
    normalize_datasets(
        object.get("d"),
        &dictionaries,
        &mut input,
        &mut dataset_metas,
        &mut ref_alerts,
        &mut warnings,
    );

    let mut global = normalize_content(object, "$", input.version, &dataset_metas, &mut warnings);
    global.alerts.extend(ref_alerts);
    apply_global_content(&mut input, global);

    if input.version == domain::FORMAT_VERSION_V3 {
        input.panels = normalize_panels(object.get("panels"), &dataset_metas, &mut warnings);
    }

    (input, warnings)
}

fn normalize_datasets(
    value: Option<&Value>,
    dictionaries: &std::collections::BTreeMap<String, Vec<String>>,
    input: &mut Report,
    dataset_metas: &mut Vec<CompactDatasetMeta>,
    ref_alerts: &mut Vec<Alert>,
    warnings: &mut Vec<Finding>,
) {
    let Some(datasets) = value.and_then(Value::as_array) else {
        return;
    };
    for (dataset_index, dataset_value) in datasets.iter().enumerate() {
        let Some(tuple) = dataset_value.as_array() else {
            continue;
        };
        let Some(dataset_id) = tuple.first().and_then(Value::as_str) else {
            continue;
        };

        if tuple.get(1).and_then(Value::as_str) == Some("ref") {
            normalize_reference_dataset(
                dataset_index,
                dataset_id,
                tuple,
                input,
                dataset_metas,
                ref_alerts,
                warnings,
            );
            continue;
        }

        let (columns_value, rows_value, is_column_major) =
            if tuple.get(1).and_then(Value::as_str) == Some("cols") {
                (tuple.get(2), tuple.get(3), true)
            } else {
                (tuple.get(1), tuple.get(2), false)
            };
        let (dataset, columns) = normalize_compact_dataset(
            columns_value
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default(),
            rows_value
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default(),
            is_column_major,
            dictionaries,
        );
        input.datasets.insert(dataset_id.to_owned(), dataset);
        dataset_metas.push(CompactDatasetMeta {
            id: dataset_id.to_owned(),
            columns,
            materialized: true,
        });
    }
}

#[allow(clippy::too_many_arguments)]
fn normalize_reference_dataset(
    dataset_index: usize,
    dataset_id: &str,
    tuple: &[Value],
    input: &mut Report,
    dataset_metas: &mut Vec<CompactDatasetMeta>,
    ref_alerts: &mut Vec<Alert>,
    warnings: &mut Vec<Finding>,
) {
    let reference = tuple.get(2).and_then(Value::as_str).unwrap_or_default();
    input.datasets.insert(
        dataset_id.to_owned(),
        Dataset {
            columns: vec![Column {
                key: "reference".to_owned(),
                label: Some("Reference".to_owned()),
                column_type: Some(domain::COLUMN_TYPE_STRING.to_owned()),
                unit: None,
                description: None,
            }],
            rows: Vec::new(),
        },
    );
    dataset_metas.push(CompactDatasetMeta {
        id: dataset_id.to_owned(),
        columns: vec![CompactColumnMeta {
            key: "reference".to_owned(),
            type_code: TYPE_CODE_STRING.to_owned(),
        }],
        materialized: false,
    });
    warnings.push(Finding {
        level: FindingLevel::Warning,
        path: format!("$.d[{dataset_index}][2]"),
        message: format!(
            "dataset '{dataset_id}' uses external ref '{reference}'; fallback preview cannot resolve source rows"
        ),
    });
    ref_alerts.push(Alert {
        level: domain::ALERT_LEVEL_INFO.to_owned(),
        title: Some("External data reference".to_owned()),
        content: format!(
            "Dataset '{dataset_id}' uses an external data reference; resolve it in the host UI tool before rendering data rows."
        ),
    });
}

fn normalize_content(
    object: &Map<String, Value>,
    path: &str,
    version: u32,
    dataset_metas: &[CompactDatasetMeta],
    warnings: &mut Vec<Finding>,
) -> NormalizedContent {
    let mut skipped_alerts = Vec::new();
    let views = normalize_compact_views(
        object.get("v"),
        &format!("{path}.v"),
        version,
        dataset_metas,
        &mut skipped_alerts,
        warnings,
    );
    let mut alerts = normalize_compact_alerts(object.get("a"));
    alerts.extend(skipped_alerts);
    NormalizedContent {
        metrics: normalize_compact_metrics(object.get("m")),
        insights: normalize_compact_string_list(object.get("i")),
        markdown: normalize_compact_markdown(object.get("md")),
        views,
        alerts,
        assumptions: normalize_compact_string_list(object.get("as")),
    }
}

fn apply_global_content(input: &mut Report, content: NormalizedContent) {
    input.metrics = content.metrics;
    input.insights = content.insights;
    input.markdown = content.markdown;
    input.views = content.views;
    input.alerts = content.alerts;
    input.assumptions = content.assumptions;
}

fn normalize_panels(
    value: Option<&Value>,
    dataset_metas: &[CompactDatasetMeta],
    warnings: &mut Vec<Finding>,
) -> Vec<ReportPanel> {
    value
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .enumerate()
        .filter_map(|(index, panel)| {
            let tuple = panel.as_array()?;
            let id = tuple.first()?.as_str()?.to_owned();
            let label = tuple.get(1)?.as_str()?.to_owned();
            let content = tuple.get(2)?.as_object()?;
            let normalized = normalize_content(
                content,
                &format!("$.panels[{index}][2]"),
                domain::FORMAT_VERSION_V3,
                dataset_metas,
                warnings,
            );
            Some(ReportPanel {
                id,
                label,
                title: optional_text(content, "t"),
                summary: optional_text(content, "s"),
                methodology: optional_text(content, "info"),
                metrics: normalized.metrics,
                insights: normalized.insights,
                markdown: normalized.markdown,
                views: normalized.views,
                alerts: normalized.alerts,
                assumptions: normalized.assumptions,
            })
        })
        .collect()
}

fn normalize_theme_control(value: Option<&Value>) -> Option<ThemeControl> {
    let object = value?.as_object()?;
    let light = object.get("light")?.as_str()?;
    let dark = object.get("dark")?.as_str()?;
    let default_mode = object.get("default")?.as_str()?;
    if !domain::THEME_CONTROL_LIGHT_THEMES.contains(&light)
        || !domain::THEME_CONTROL_DARK_THEMES.contains(&dark)
        || !domain::THEME_CONTROL_DEFAULTS.contains(&default_mode)
    {
        return None;
    }
    Some(ThemeControl {
        light: light.to_owned(),
        dark: dark.to_owned(),
        default_mode: default_mode.to_owned(),
    })
}

fn optional_text(object: &Map<String, Value>, key: &str) -> Option<String> {
    object
        .get(key)
        .and_then(Value::as_str)
        .map(ToOwned::to_owned)
}

fn is_theme(value: &str) -> bool {
    domain::THEMES.contains(&value)
}

fn is_density(value: &str) -> bool {
    domain::DENSITIES.contains(&value)
}

fn is_emphasis(value: &str) -> bool {
    domain::EMPHASES.contains(&value)
}
