use std::collections::BTreeMap;

use serde_json::Value;

use crate::{
    domain::{
        Alert, Dataset, MarkdownSection, Metric, Report, ReportPanel, ViewIntent,
        selected_column_indexes,
    },
    markdown::markdown_to_html_with_heading_offset,
    options::ThemeTokens,
};

use super::{
    assets::{RENDERER_CSS, render_content_security_policy, theme_token_style_content},
    formatting::{
        class_token, escape_html, format_cell_value, format_metric, titleize_chart_name, view_title,
    },
    static_charts::render_chart_or_table,
};

const FOOTER: &str = "<footer class=\"footer\">Structured report generated from validated input; payload text was escaped.</footer>";

#[derive(Clone, Copy)]
struct HeadingContext {
    card: usize,
    markdown_offset: usize,
}

const GLOBAL_HEADINGS: HeadingContext = HeadingContext {
    card: 2,
    markdown_offset: 2,
};
const PANEL_HEADINGS: HeadingContext = HeadingContext {
    card: 3,
    markdown_offset: 3,
};

struct ContentSlices<'a> {
    alerts: &'a [Alert],
    metrics: &'a [Metric],
    insights: &'a [String],
    markdown: &'a [MarkdownSection],
    views: &'a [ViewIntent],
    assumptions: &'a [String],
}

impl<'a> ContentSlices<'a> {
    fn from_report(report: &'a Report) -> Self {
        Self {
            alerts: &report.alerts,
            metrics: &report.metrics,
            insights: &report.insights,
            markdown: &report.markdown,
            views: &report.views,
            assumptions: &report.assumptions,
        }
    }

    fn from_panel(panel: &'a ReportPanel) -> Self {
        Self {
            alerts: &panel.alerts,
            metrics: &panel.metrics,
            insights: &panel.insights,
            markdown: &panel.markdown,
            views: &panel.views,
            assumptions: &panel.assumptions,
        }
    }
}

#[must_use]
pub fn render_static_html(input: &Report) -> String {
    render_static_html_with_theme_tokens_and_language(input, &ThemeTokens::default(), "en")
}

#[must_use]
pub fn render_static_html_with_theme_tokens(input: &Report, theme_tokens: &ThemeTokens) -> String {
    render_static_html_with_theme_tokens_and_language(input, theme_tokens, "en")
}

#[must_use]
pub fn render_static_html_with_theme_tokens_and_language(
    input: &Report,
    theme_tokens: &ThemeTokens,
    document_language: &str,
) -> String {
    let title = escape_html(input.title.as_deref().unwrap_or("Agent UI Report"));
    let theme = escape_html(static_theme(input));
    let token_style_content = theme_token_style_content(theme_tokens);
    let token_style = token_style_content
        .as_deref()
        .map_or_else(String::new, |content| format!("\n<style>{content}</style>"));
    let mut styles = vec![RENDERER_CSS];
    styles.extend(token_style_content.as_deref());
    let csp = render_content_security_policy(None, &styles, false);
    let report_version = if input.version == 3 {
        format!(" data-report-version=\"{}\"", input.version)
    } else {
        String::new()
    };
    let mut parts = vec![
        "<!doctype html>".to_owned(),
        format!("<html lang=\"{}\">", escape_html(document_language)),
        "<head>".to_owned(),
        "<meta charset=\"utf-8\">".to_owned(),
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">".to_owned(),
        format!("<meta http-equiv=\"Content-Security-Policy\" content=\"{csp}\">"),
        format!("<title>{title}</title>"),
        format!("<style>{}</style>{token_style}", RENDERER_CSS),
        "</head>".to_owned(),
        format!("<body class=\"agent-ui-standalone\" data-theme=\"{theme}\">"),
        format!(
            "<main class=\"agent-ui-render\" data-theme=\"{theme}\"{report_version} data-density=\"{}\" data-emphasis=\"{}\">",
            escape_html(input.density.as_deref().unwrap_or("comfortable")),
            escape_html(input.emphasis.as_deref().unwrap_or("strong"))
        ),
        "<header class=\"report-header\">".to_owned(),
        format!("<h1>{title}</h1>"),
    ];
    if let Some(summary) = &input.summary {
        parts.push(format!("<p class=\"summary\">{}</p>", escape_html(summary)));
    }
    parts.push("</header>".to_owned());
    parts.push(render_content(
        &ContentSlices::from_report(input),
        &input.datasets,
        GLOBAL_HEADINGS,
    ));
    if input.version == 3 {
        parts.push(render_panel_toc(&input.panels));
        parts.extend(
            input
                .panels
                .iter()
                .map(|panel| render_panel(panel, &input.datasets)),
        );
    }
    parts.push(FOOTER.to_owned());
    parts.push("</main></body></html>".to_owned());
    parts
        .into_iter()
        .filter(|item| !item.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
        + "\n"
}

fn static_theme(input: &Report) -> &str {
    input
        .theme_control
        .as_ref()
        .map(|control| control.light.as_str())
        .or(input.theme.as_deref())
        .unwrap_or("report-light")
}

fn render_content(
    content: &ContentSlices<'_>,
    datasets: &BTreeMap<String, Dataset>,
    headings: HeadingContext,
) -> String {
    let mut blocks = vec![
        render_alerts(content.alerts),
        render_metrics(content.metrics),
        render_insights(content.insights, headings.card),
    ];
    blocks.extend(content.markdown.iter().map(|section| {
        format!(
            "<section class=\"card markdown-card\">{}<div class=\"report-prose\">{}</div></section>",
            section
                .title
                .as_ref()
                .map_or_else(String::new, |title| heading_html(headings.card, title)),
            markdown_to_html_with_heading_offset(&section.content, headings.markdown_offset)
        )
    }));
    blocks.push(render_views(
        content.views,
        datasets,
        headings.card,
        headings.markdown_offset,
    ));
    blocks.push(render_assumptions(content.assumptions, headings.card));
    blocks
        .into_iter()
        .filter(|block| !block.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

fn render_panel_toc(panels: &[ReportPanel]) -> String {
    if panels.is_empty() {
        return String::new();
    }
    let items = panels
        .iter()
        .map(|panel| {
            format!(
                "<li><a href=\"#panel-{}\">{}</a></li>",
                escape_html(&panel.id),
                escape_html(&panel.label)
            )
        })
        .collect::<Vec<_>>()
        .join("");
    format!(
        "<nav class=\"card report-toc\" aria-label=\"Report sections\"><h2>Report sections</h2><ol>{items}</ol></nav>"
    )
}

fn render_panel(panel: &ReportPanel, datasets: &BTreeMap<String, Dataset>) -> String {
    let anchor = format!("panel-{}", escape_html(&panel.id));
    let title = panel.title.as_deref().unwrap_or(&panel.label);
    let mut parts = vec![
        format!(
            "<section class=\"report-panel report-static-panel\" id=\"{anchor}\" aria-labelledby=\"{anchor}-heading\">"
        ),
        "<div class=\"panel-heading\">".to_owned(),
        format!("<h2 id=\"{anchor}-heading\">{}</h2>", escape_html(title)),
    ];
    if let Some(summary) = &panel.summary {
        parts.push(format!(
            "<p class=\"panel-summary\">{}</p>",
            escape_html(summary)
        ));
    }
    if let Some(methodology) = &panel.methodology {
        parts.push(render_methodology(
            methodology,
            GLOBAL_HEADINGS.markdown_offset,
        ));
    }
    parts.push("</div>".to_owned());
    parts.push(render_content(
        &ContentSlices::from_panel(panel),
        datasets,
        PANEL_HEADINGS,
    ));
    parts.push("</section>".to_owned());
    parts.join("\n")
}

fn render_methodology(content: &str, heading_offset: usize) -> String {
    format!(
        "<details class=\"methodology-content\" open><summary>Methodology</summary><div class=\"report-prose\">{}</div></details>",
        markdown_to_html_with_heading_offset(content, heading_offset)
    )
}

fn heading_html(level: usize, title: &str) -> String {
    let level = level.clamp(2, 6);
    format!("<h{level}>{}</h{level}>", escape_html(title))
}

fn render_alerts(alerts: &[Alert]) -> String {
    if alerts.is_empty() {
        return String::new();
    }
    let items = alerts
        .iter()
        .map(|alert| {
            format!(
                "<article class=\"alert alert-{}\" role=\"{}\">{}<p>{}</p></article>",
                class_token(&alert.level),
                if matches!(alert.level.as_str(), "error" | "critical") {
                    "alert"
                } else {
                    "status"
                },
                alert.title.as_ref().map_or(String::new(), |title| format!(
                    "<strong>{}</strong>",
                    escape_html(title)
                )),
                escape_html(&alert.content)
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    format!("<section class=\"alerts\" aria-label=\"Alerts\">{items}</section>")
}

fn render_metrics(metrics: &[Metric]) -> String {
    if metrics.is_empty() {
        return String::new();
    }
    let items = metrics
        .iter()
        .map(|metric| {
            format!(
                "<article class=\"metric-card\"><div class=\"metric-label\">{}</div><div class=\"metric-value\">{}</div>{}</article>",
                escape_html(&metric.label),
                escape_html(&format_metric(metric)),
                metric.delta.as_ref().and_then(|delta| delta.label.as_ref()).map_or(String::new(), |label| format!("<div class=\"metric-delta\">{}</div>", escape_html(label)))
            )
        })
        .collect::<Vec<_>>()
        .join("\n");
    format!("<section class=\"metrics\" aria-label=\"Metrics\">{items}</section>")
}

fn render_insights(insights: &[String], heading_level: usize) -> String {
    if insights.is_empty() {
        return String::new();
    }
    let items = insights
        .iter()
        .map(|item| format!("<li>{}</li>", escape_html(item)))
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        "<section class=\"card\">{}<ul class=\"insights\">{items}</ul></section>",
        heading_html(heading_level, "Key insights")
    )
}

fn render_views(
    views: &[ViewIntent],
    datasets: &BTreeMap<String, Dataset>,
    heading_level: usize,
    methodology_heading_offset: usize,
) -> String {
    views
        .iter()
        .enumerate()
        .map(|(index, view)| {
            let fallback_title = if view.intent == crate::domain::VIEW_INTENT_CHART {
                view.chart
                    .as_deref()
                    .map_or_else(|| "Chart".to_owned(), titleize_chart_name)
            } else {
                view_title(view, index)
            };
            let title = view.title.as_deref().unwrap_or(&fallback_title);
            let body = datasets.get(&view.data).map_or_else(
                || "<p class=\"empty\">No dataset available for this view.</p>".to_owned(),
                |dataset| {
                    if view.intent == crate::domain::VIEW_INTENT_CHART {
                        format!(
                            "<p class=\"chart-static-note\">Interactive {} chart available in the JavaScript-enabled HTML output.</p>{}",
                            escape_html(view.chart.as_deref().unwrap_or("advanced")),
                            render_table(dataset)
                        )
                    } else if view.intent == "precise_records" {
                        render_table_for_view(dataset, view)
                    } else {
                        render_chart_or_table(dataset, view)
                    }
                },
            );
            let methodology = view.methodology.as_ref().map_or_else(String::new, |content| {
                render_methodology(content, methodology_heading_offset)
            });
            format!(
                "<section class=\"card\">{}{methodology}{body}</section>",
                heading_html(heading_level, title)
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn render_assumptions(assumptions: &[String], heading_level: usize) -> String {
    if assumptions.is_empty() {
        return String::new();
    }
    let items = assumptions
        .iter()
        .map(|item| format!("<li>{}</li>", escape_html(item)))
        .collect::<Vec<_>>()
        .join("\n");
    format!(
        "<section class=\"card muted\">{}<ul>{items}</ul></section>",
        heading_html(heading_level, "Assumptions and limitations")
    )
}

fn render_table_for_view(dataset: &Dataset, view: &ViewIntent) -> String {
    let mut columns = selected_column_indexes(dataset, view);
    if columns.is_empty() {
        columns.extend(0..dataset.columns.len());
    }
    render_table_with_columns(dataset, &columns, "Dataset table")
}

pub(super) fn render_table(dataset: &Dataset) -> String {
    let columns = (0..dataset.columns.len()).collect::<Vec<_>>();
    render_table_with_columns(dataset, &columns, "Dataset table")
}

fn render_table_with_columns(dataset: &Dataset, columns: &[usize], caption: &str) -> String {
    let caption = escape_html(caption);
    let headers = columns
        .iter()
        .filter_map(|index| dataset.columns.get(*index))
        .map(|column| {
            format!(
                "<th>{}</th>",
                escape_html(column.label.as_deref().unwrap_or(&column.key))
            )
        })
        .collect::<Vec<_>>()
        .join("");
    let body = if dataset.rows.is_empty() {
        format!(
            "<tr><td colspan=\"{}\" class=\"empty\">No rows</td></tr>",
            columns.len().max(1)
        )
    } else {
        dataset
            .rows
            .iter()
            .map(|row| {
                let cells = columns
                    .iter()
                    .filter_map(|index| dataset.columns.get(*index).map(|column| (*index, column)))
                    .map(|(index, column)| {
                        format!(
                            "<td><span>{}</span></td>",
                            escape_html(&format_cell_value(
                                row.get(index).unwrap_or(&Value::Null),
                                Some(column)
                            ))
                        )
                    })
                    .collect::<Vec<_>>()
                    .join("");
                format!("<tr>{cells}</tr>")
            })
            .collect::<Vec<_>>()
            .join("\n")
    };
    format!(
        "<div class=\"table-wrap\" role=\"region\" aria-label=\"{caption}\" tabindex=\"0\"><table><caption>{caption}</caption><thead><tr>{headers}</tr></thead><tbody>{body}</tbody></table></div>"
    )
}
