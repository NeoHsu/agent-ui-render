use std::collections::BTreeMap;

use serde_json::{Map, Value, json};

use crate::{
    chart::{
        bar_orientation_for_view, chart_kind_for_view, first_non_measure_column,
        first_numeric_columns,
    },
    domain::{
        Alert, Dataset, FORMAT_VERSION_V3, MarkdownSection, Metric, Report, ReportPanel,
        SPEC_SCHEMA, ViewIntent, selected_column_indexes,
    },
};

struct ReportContent<'a> {
    metrics: &'a [Metric],
    insights: &'a [String],
    markdown: &'a [MarkdownSection],
    views: &'a [ViewIntent],
    alerts: &'a [Alert],
    assumptions: &'a [String],
}

impl<'a> ReportContent<'a> {
    fn from_report(report: &'a Report) -> Self {
        Self {
            metrics: &report.metrics,
            insights: &report.insights,
            markdown: &report.markdown,
            views: &report.views,
            alerts: &report.alerts,
            assumptions: &report.assumptions,
        }
    }

    fn from_panel(panel: &'a ReportPanel) -> Self {
        Self {
            metrics: &panel.metrics,
            insights: &panel.insights,
            markdown: &panel.markdown,
            views: &panel.views,
            alerts: &panel.alerts,
            assumptions: &panel.assumptions,
        }
    }
}

#[must_use]
pub fn plan_ui_spec(input: &Report) -> Value {
    let mut spec = Map::new();
    spec.insert("schema".to_owned(), json!(SPEC_SCHEMA));
    spec.insert("version".to_owned(), json!(input.version));
    if let Some(title) = &input.title {
        spec.insert("title".to_owned(), json!(title));
    }
    if let Some(summary) = &input.summary {
        spec.insert("summary".to_owned(), json!(summary));
    }
    if let Some(theme) = &input.theme {
        spec.insert("theme".to_owned(), json!(theme));
    }
    if let Some(theme_control) = &input.theme_control {
        spec.insert("themeControl".to_owned(), json!(theme_control));
    }
    if let Some(density) = &input.density {
        spec.insert("density".to_owned(), json!(density));
    }
    if let Some(emphasis) = &input.emphasis {
        spec.insert("emphasis".to_owned(), json!(emphasis));
    }
    if !input.datasets.is_empty() {
        spec.insert("datasets".to_owned(), json!(input.datasets));
    }

    let global_scope = (input.version == FORMAT_VERSION_V3).then_some("global");
    spec.insert(
        "blocks".to_owned(),
        Value::Array(plan_blocks(
            &input.datasets,
            ReportContent::from_report(input),
            global_scope,
        )),
    );
    if input.version == FORMAT_VERSION_V3 {
        spec.insert(
            "panels".to_owned(),
            Value::Array(
                input
                    .panels
                    .iter()
                    .map(|panel| plan_panel(input, panel))
                    .collect(),
            ),
        );
    }
    Value::Object(spec)
}

fn plan_panel(input: &Report, panel: &ReportPanel) -> Value {
    let scope = format!("panel_{}", panel.id);
    json!({
        "id": panel.id,
        "label": panel.label,
        "title": panel.title.as_deref().unwrap_or(&panel.label),
        "summary": panel.summary,
        "methodology": panel.methodology,
        "blocks": plan_blocks(
            &input.datasets,
            ReportContent::from_panel(panel),
            Some(&scope),
        ),
    })
}

fn plan_blocks(
    datasets: &BTreeMap<String, Dataset>,
    content: ReportContent<'_>,
    scope: Option<&str>,
) -> Vec<Value> {
    let mut blocks = Vec::new();
    add_alert_blocks(&mut blocks, content.alerts, scope);
    add_metric_blocks(&mut blocks, content.metrics, scope);
    add_insight_blocks(&mut blocks, content.insights, scope);
    add_markdown_blocks(&mut blocks, content.markdown, scope);
    add_view_blocks(&mut blocks, datasets, content.views, scope);
    add_assumption_blocks(&mut blocks, content.assumptions, scope);
    blocks
}

fn add_metric_blocks(blocks: &mut Vec<Value>, metrics: &[Metric], scope: Option<&str>) {
    for (index, metric) in metrics.iter().enumerate() {
        let subject = slug(&metric.label, index + 1);
        let mut block = Map::new();
        block.insert(
            "id".to_owned(),
            json!(scoped_id(
                scope,
                "metric",
                Some(&subject),
                index,
                &format!("metric_{subject}"),
            )),
        );
        block.insert("type".to_owned(), json!("metric"));
        block.insert("label".to_owned(), json!(metric.label));
        block.insert("value".to_owned(), metric.value.clone());
        if let Some(format) = &metric.format {
            block.insert("format".to_owned(), json!(format));
        }
        if let Some(unit) = &metric.unit {
            block.insert("unit".to_owned(), json!(unit));
        }
        if let Some(delta) = &metric.delta {
            block.insert("delta".to_owned(), json!(delta));
        }
        blocks.push(Value::Object(block));
    }
}

fn add_insight_blocks(blocks: &mut Vec<Value>, insights: &[String], scope: Option<&str>) {
    for (index, insight) in insights.iter().enumerate() {
        blocks.push(json!({
            "id": scoped_id(
                scope,
                "insight",
                None,
                index,
                &format!("insight_{}", index + 1),
            ),
            "type": "text",
            "variant": "insight",
            "content": insight,
        }));
    }
}

fn add_markdown_blocks(blocks: &mut Vec<Value>, markdown: &[MarkdownSection], scope: Option<&str>) {
    for (index, section) in markdown.iter().enumerate() {
        let mut block = Map::new();
        block.insert(
            "id".to_owned(),
            json!(scoped_id(
                scope,
                "markdown",
                None,
                index,
                &format!("markdown_{}", index + 1),
            )),
        );
        block.insert("type".to_owned(), json!("markdown"));
        block.insert("content".to_owned(), json!(section.content));
        if let Some(title) = &section.title {
            block.insert("title".to_owned(), json!(title));
        }
        blocks.push(Value::Object(block));
    }
}

fn add_view_blocks(
    blocks: &mut Vec<Value>,
    datasets: &BTreeMap<String, Dataset>,
    views: &[ViewIntent],
    scope: Option<&str>,
) {
    for (index, view) in views.iter().enumerate() {
        if view.intent == crate::domain::VIEW_INTENT_CHART {
            add_advanced_chart_block(blocks, view, index, scope);
            continue;
        }
        let Some(dataset) = datasets.get(&view.data) else {
            continue;
        };
        if view.intent == crate::domain::VIEW_INTENT_OVERVIEW {
            add_overview_block(blocks, view, index, scope);
            continue;
        }
        if view.intent == crate::domain::VIEW_INTENT_PRECISE_RECORDS {
            add_table_block(blocks, dataset, view, index, scope);
            continue;
        }
        add_legacy_chart_block(blocks, dataset, view, index, scope);
    }
}

fn add_advanced_chart_block(
    blocks: &mut Vec<Value>,
    view: &ViewIntent,
    index: usize,
    scope: Option<&str>,
) {
    let Some(spec) = &view.spec else {
        return;
    };
    let data_slug = slug(&view.data, index + 1);
    let mut block = Map::new();
    block.insert(
        "id".to_owned(),
        json!(scoped_id(
            scope,
            "chart",
            Some(&data_slug),
            index,
            &format!("chart_v2_{}", index + 1),
        )),
    );
    block.insert("type".to_owned(), json!("chart"));
    block.insert(
        "chart".to_owned(),
        json!(view.chart.as_deref().unwrap_or("chart")),
    );
    block.insert("data".to_owned(), json!(view.data));
    block.insert("spec".to_owned(), spec.clone());
    if let Some(datasets) = &view.datasets {
        block.insert("datasets".to_owned(), json!(datasets));
    }
    add_view_presentation(&mut block, view);
    blocks.push(Value::Object(block));
}

fn add_overview_block(
    blocks: &mut Vec<Value>,
    view: &ViewIntent,
    index: usize,
    scope: Option<&str>,
) {
    let content = if let Some(title) = &view.title {
        title
    } else if scope.is_some() {
        "Overview"
    } else {
        return;
    };
    let mut block = Map::new();
    block.insert(
        "id".to_owned(),
        json!(scoped_id(
            scope,
            "overview",
            None,
            index,
            &format!("overview_{}", index + 1),
        )),
    );
    block.insert("type".to_owned(), json!("text"));
    block.insert("variant".to_owned(), json!("paragraph"));
    block.insert("content".to_owned(), json!(content));
    add_view_presentation(&mut block, view);
    blocks.push(Value::Object(block));
}

fn add_table_block(
    blocks: &mut Vec<Value>,
    dataset: &Dataset,
    view: &ViewIntent,
    index: usize,
    scope: Option<&str>,
) {
    let data_slug = slug(&view.data, index + 1);
    let mut block = Map::new();
    block.insert(
        "id".to_owned(),
        json!(scoped_id(
            scope,
            "table",
            Some(&data_slug),
            index,
            &format!("table_{data_slug}"),
        )),
    );
    block.insert("type".to_owned(), json!("table"));
    block.insert("data".to_owned(), json!(view.data));
    let columns = selected_column_indexes(dataset, view)
        .into_iter()
        .filter_map(|index| dataset.columns.get(index))
        .map(|column| column.key.clone())
        .collect::<Vec<_>>();
    if !columns.is_empty() {
        block.insert("columns".to_owned(), json!(columns));
    }
    add_view_presentation(&mut block, view);
    blocks.push(Value::Object(block));
}

fn add_legacy_chart_block(
    blocks: &mut Vec<Value>,
    dataset: &Dataset,
    view: &ViewIntent,
    index: usize,
    scope: Option<&str>,
) {
    let measures = view.measures.clone().unwrap_or_default();
    let x = view
        .x
        .clone()
        .or_else(|| first_non_measure_column(dataset, &measures));
    let y = if measures.is_empty() {
        first_numeric_columns(dataset, 1)
    } else {
        measures
    };
    let data_slug = slug(&view.data, index + 1);
    let (Some(x), false) = (x, y.is_empty()) else {
        let mut block = Map::new();
        block.insert(
            "id".to_owned(),
            json!(scoped_id(
                scope,
                "table_fallback",
                Some(&data_slug),
                index,
                &format!("table_fallback_{data_slug}"),
            )),
        );
        block.insert("type".to_owned(), json!("table"));
        block.insert("data".to_owned(), json!(view.data));
        block.insert(
            "title".to_owned(),
            json!(
                view.title
                    .clone()
                    .unwrap_or_else(|| format!("{} data", view.intent.replace('_', " ")))
            ),
        );
        add_view_presentation(&mut block, view);
        blocks.push(Value::Object(block));
        return;
    };
    let mut block = Map::new();
    let intent_slug = slug(&view.intent, index + 1);
    block.insert(
        "id".to_owned(),
        json!(scoped_id(
            scope,
            "chart",
            Some(&data_slug),
            index,
            &format!("chart_{data_slug}_{intent_slug}_{}", index + 1),
        )),
    );
    block.insert("type".to_owned(), json!("chart"));
    let chart_kind = chart_kind_for_view(view, dataset);
    block.insert("chart".to_owned(), json!(chart_kind));
    if chart_kind == "bar" {
        block.insert(
            "orientation".to_owned(),
            json!(bar_orientation_for_view(view, dataset)),
        );
    }
    block.insert("data".to_owned(), json!(view.data));
    block.insert("x".to_owned(), json!(x));
    block.insert("y".to_owned(), json!(y));
    add_view_presentation(&mut block, view);
    blocks.push(Value::Object(block));
}

fn add_view_presentation(block: &mut Map<String, Value>, view: &ViewIntent) {
    if let Some(title) = &view.title {
        block.insert("title".to_owned(), json!(title));
    }
    if let Some(methodology) = &view.methodology {
        block.insert("methodology".to_owned(), json!(methodology));
    }
    if let Some(layout) = &view.layout {
        block.insert("layout".to_owned(), json!(layout));
    }
}

fn add_alert_blocks(blocks: &mut Vec<Value>, alerts: &[Alert], scope: Option<&str>) {
    for (index, alert) in alerts.iter().enumerate() {
        let mut block = Map::new();
        block.insert(
            "id".to_owned(),
            json!(scoped_id(
                scope,
                "alert",
                None,
                index,
                &format!("alert_{}", index + 1),
            )),
        );
        block.insert("type".to_owned(), json!("alert"));
        block.insert("level".to_owned(), json!(alert.level));
        block.insert("content".to_owned(), json!(alert.content));
        if let Some(title) = &alert.title {
            block.insert("title".to_owned(), json!(title));
        }
        blocks.push(Value::Object(block));
    }
}

fn add_assumption_blocks(blocks: &mut Vec<Value>, assumptions: &[String], scope: Option<&str>) {
    for (index, assumption) in assumptions.iter().enumerate() {
        blocks.push(json!({
            "id": scoped_id(
                scope,
                "assumption",
                None,
                index,
                &format!("assumption_{}", index + 1),
            ),
            "type": "text",
            "variant": "assumption",
            "content": assumption,
        }));
    }
}

fn scoped_id(
    scope: Option<&str>,
    kind: &str,
    subject: Option<&str>,
    index: usize,
    legacy: &str,
) -> String {
    let Some(scope) = scope else {
        return legacy.to_owned();
    };
    match subject {
        Some(subject) => format!("{scope}_{kind}_{subject}_{}", index + 1),
        None => format!("{scope}_{kind}_{}", index + 1),
    }
}

fn slug(value: &str, fallback: usize) -> String {
    let slug = value
        .chars()
        .map(|ch| {
            if ch.is_ascii_alphanumeric() {
                ch.to_ascii_lowercase()
            } else {
                '_'
            }
        })
        .collect::<String>()
        .split('_')
        .filter(|part| !part.is_empty())
        .collect::<Vec<_>>()
        .join("_");
    if slug.is_empty() {
        fallback.to_string()
    } else {
        slug
    }
}
