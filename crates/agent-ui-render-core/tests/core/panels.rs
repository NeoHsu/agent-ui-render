use super::*;

fn compact_v3_payload() -> Value {
    json!({
        "version": 3,
        "t": "Synthetic Fleet Review",
        "themeControl": {
            "light": "report-light",
            "dark": "technical-dark",
            "default": "system"
        },
        "d": [
            [
                "coverage",
                [["stage", "s"], ["agents", "n"]],
                [["Active", 100], ["Baseline", 64]]
            ]
        ],
        "m": [["Active agents", 100, "n"]],
        "panels": [
            [
                "overview",
                "Overview",
                {
                    "s": "Synthetic aggregate summary.",
                    "info": "**Method.** Uses invented aggregate values.",
                    "v": [
                        [
                            "b",
                            0,
                            0,
                            [1],
                            {
                                "t": "Coverage",
                                "info": "Active endpoints are the denominator.",
                                "span": "half"
                            }
                        ]
                    ]
                }
            ],
            [
                "trend",
                "Trend",
                {
                    "v": [
                        [
                            "ln",
                            0,
                            0,
                            [1],
                            {
                                "t": "Synthetic trend",
                                "pt": true,
                                "span": "full",
                                "info": "Rows are synthetic."
                            }
                        ]
                    ]
                }
            ],
            [
                "records",
                "Records",
                {
                    "v": [
                        [
                            "r",
                            0,
                            [0, 1],
                            {
                                "t": "Projected records",
                                "span": "full"
                            }
                        ]
                    ]
                }
            ]
        ]
    })
}

fn normalized_v3_payload() -> Value {
    json!({
        "schema": "ui.input.normalized",
        "version": 3,
        "title": "Synthetic Fleet Review",
        "themeControl": {
            "light": "report-light",
            "dark": "technical-dark",
            "default": "system"
        },
        "datasets": {
            "coverage": {
                "columns": [
                    {"key": "stage", "type": "string"},
                    {"key": "agents", "type": "number"}
                ],
                "rows": [["Active", 100], ["Baseline", 64]]
            }
        },
        "metrics": [{"label": "Active agents", "value": 100}],
        "panels": [
            {
                "id": "overview",
                "label": "Overview",
                "summary": "Synthetic aggregate summary.",
                "methodology": "Uses invented aggregate values.",
                "views": [
                    {
                        "intent": "comparison",
                        "data": "coverage",
                        "x": "stage",
                        "measures": ["agents"],
                        "title": "Coverage",
                        "methodology": "Active endpoints are the denominator.",
                        "layout": "half"
                    }
                ]
            }
        ]
    })
}

#[test]
fn compact_v3_schema_and_validator_accept_governed_panels() -> Result<(), Box<dyn Error>> {
    let payload = compact_v3_payload();
    let report = validate_report(&payload);
    assert!(report.errors.is_empty(), "{:#?}", report.errors);
    assert!(report.warnings.is_empty(), "{:#?}", report.warnings);
    assert_schema_valid(
        &schema_validator(COMPACT_V3_SCHEMA)?,
        "compact v3",
        &payload,
    );
    Ok(())
}

#[test]
fn compact_v3_normalizes_and_plans_hierarchical_panels() -> Result<(), Box<dyn Error>> {
    let normalized = normalize_report(&compact_v3_payload())?.input;
    assert_eq!(normalized.version, domain::FORMAT_VERSION_V3);
    assert_eq!(normalized.panels.len(), 3);
    assert_eq!(
        normalized
            .theme_control
            .as_ref()
            .map(|item| item.default_mode.as_str()),
        Some("system")
    );
    assert_eq!(normalized.panels[0].id, "overview");
    assert_eq!(
        normalized.panels[0].views[0].title.as_deref(),
        Some("Coverage")
    );
    assert_eq!(
        normalized.panels[0].views[0].layout.as_deref(),
        Some("half")
    );
    assert_eq!(
        normalized.panels[0].views[0].methodology.as_deref(),
        Some("Active endpoints are the denominator.")
    );
    let advanced = &normalized.panels[1].views[0];
    assert_eq!(advanced.intent, domain::VIEW_INTENT_CHART);
    assert_eq!(advanced.layout.as_deref(), Some("full"));
    assert!(advanced.spec.is_some());
    assert!(!contains_key(
        advanced.spec.as_ref().expect("advanced spec"),
        "info"
    ));
    assert!(!contains_key(
        advanced.spec.as_ref().expect("advanced spec"),
        "span"
    ));

    let normalized_value = serde_json::to_value(&normalized)?;
    assert_schema_valid(
        &schema_validator(NORMALIZED_V3_SCHEMA)?,
        "normalized compact v3",
        &normalized_value,
    );

    let spec = plan_ui_spec(&normalized);
    assert_schema_valid(&schema_validator(SPEC_V3_SCHEMA)?, "planned v3", &spec);
    assert_eq!(spec["blocks"][0]["id"], "global_metric_active_agents_1");
    assert_eq!(spec["panels"][0]["title"], "Overview");
    assert_eq!(
        spec["panels"][0]["blocks"][0]["id"],
        "panel_overview_chart_coverage_1"
    );
    assert_eq!(spec["panels"][0]["blocks"][0]["layout"], "half");
    assert_eq!(
        spec["panels"][0]["blocks"][0]["methodology"],
        "Active endpoints are the denominator."
    );
    assert_eq!(
        spec["panels"][1]["blocks"][0]["id"],
        "panel_trend_chart_coverage_1"
    );
    assert_eq!(
        spec["panels"][2]["blocks"][0]["id"],
        "panel_records_table_coverage_1"
    );

    let mut ids = BTreeSet::new();
    for block in spec["blocks"].as_array().into_iter().flatten() {
        assert!(ids.insert(block["id"].as_str().expect("global block id")));
    }
    for panel in spec["panels"].as_array().into_iter().flatten() {
        for block in panel["blocks"].as_array().into_iter().flatten() {
            assert!(ids.insert(block["id"].as_str().expect("panel block id")));
        }
    }
    Ok(())
}

#[test]
fn v3_global_and_panel_block_order_is_stable() -> Result<(), Box<dyn Error>> {
    let payload = json!({
        "version": 3,
        "d": [["data", [["label", "s"], ["value", "n"]], [["A", 1]]]],
        "a": [["i", "Global alert"]],
        "m": [["Global metric", 1]],
        "i": ["Global insight"],
        "md": [["Global markdown"]],
        "v": [["b", 0, 0, [1]]],
        "as": ["Global assumption"],
        "panels": [[
            "one",
            "One",
            {
                "a": [["w", "Panel alert"]],
                "m": [["Panel metric", 1]],
                "i": ["Panel insight"],
                "md": [["Panel markdown"]],
                "v": [["r", 0]],
                "as": ["Panel assumption"]
            }
        ]]
    });
    let spec = plan_ui_spec(&normalize_report(&payload)?.input);
    let global = spec["blocks"].as_array().expect("global blocks");
    assert_eq!(
        global
            .iter()
            .map(|block| block["type"].as_str().expect("block type"))
            .collect::<Vec<_>>(),
        ["alert", "metric", "text", "markdown", "chart", "text"]
    );
    assert_eq!(global[2]["variant"], "insight");
    assert_eq!(global[5]["variant"], "assumption");

    let panel = spec["panels"][0]["blocks"]
        .as_array()
        .expect("panel blocks");
    assert_eq!(
        panel
            .iter()
            .map(|block| block["type"].as_str().expect("block type"))
            .collect::<Vec<_>>(),
        ["alert", "metric", "text", "markdown", "table", "text"]
    );
    assert_eq!(panel[2]["variant"], "insight");
    assert_eq!(panel[5]["variant"], "assumption");
    Ok(())
}

fn contains_key(value: &Value, target: &str) -> bool {
    match value {
        Value::Object(object) => {
            object.contains_key(target) || object.values().any(|value| contains_key(value, target))
        }
        Value::Array(items) => items.iter().any(|value| contains_key(value, target)),
        _ => false,
    }
}

#[test]
fn panel_view_normalization_warnings_keep_panel_paths_and_alerts() -> Result<(), Box<dyn Error>> {
    let payload = json!({
        "version": 3,
        "d": [["data", [["label", "s"], ["value", "n"]], [["A", 1]]]],
        "panels": [
            ["one", "One", {"v": [["b", 0, 0, [99], {"t": "Invalid"}]]}]
        ]
    });
    let result = normalize_report(&payload)?;
    assert!(
        result
            .warnings
            .iter()
            .any(|finding| { finding.path == "$.panels[0][2].v[0]" })
    );
    assert_eq!(result.input.panels[0].alerts.len(), 1);
    assert_eq!(
        result.input.panels[0].alerts[0].title.as_deref(),
        Some("Skipped view")
    );
    assert!(result.input.alerts.is_empty());
    Ok(())
}

#[test]
fn normalized_v3_schema_and_validator_accept_governed_panels() -> Result<(), Box<dyn Error>> {
    let payload = normalized_v3_payload();
    let report = agent_ui_render_core::validate_normalized_report(&payload);
    assert!(report.errors.is_empty(), "{:#?}", report.errors);
    assert!(report.warnings.is_empty(), "{:#?}", report.warnings);
    assert_schema_valid(
        &schema_validator(NORMALIZED_V3_SCHEMA)?,
        "normalized v3",
        &payload,
    );
    Ok(())
}

#[test]
fn spec_v3_schema_accepts_hierarchical_blocks() -> Result<(), Box<dyn Error>> {
    let spec = json!({
        "schema": "ui.spec",
        "version": 3,
        "themeControl": {
            "light": "executive-clean",
            "dark": "technical-dark",
            "default": "dark"
        },
        "blocks": [
            {"id": "metric_1", "type": "metric", "label": "Agents", "value": 100}
        ],
        "panels": [
            {
                "id": "overview",
                "label": "Overview",
                "title": "Analysis overview",
                "summary": null,
                "methodology": "Synthetic method.",
                "blocks": [
                    {
                        "id": "panel_overview_chart_coverage_1",
                        "type": "chart",
                        "chart": "bar",
                        "data": "coverage",
                        "x": "stage",
                        "y": ["agents"],
                        "methodology": "Synthetic denominator.",
                        "layout": "full"
                    }
                ]
            }
        ]
    });
    assert_schema_valid(&schema_validator(SPEC_V3_SCHEMA)?, "spec v3", &spec);
    Ok(())
}

#[test]
fn default_report_omits_all_v3_fields() -> Result<(), Box<dyn Error>> {
    let report = domain::Report::default();
    let value = serde_json::to_value(report)?;
    assert_eq!(value["version"], domain::FORMAT_VERSION);
    assert!(value.get("themeControl").is_none());
    assert!(value.get("panels").is_none());

    let view = domain::ViewIntent {
        intent: domain::VIEW_INTENT_OVERVIEW.to_owned(),
        data: "data".to_owned(),
        x: None,
        measures: None,
        dimensions: None,
        columns: None,
        priority: None,
        title: None,
        methodology: None,
        layout: None,
        chart: None,
        datasets: None,
        spec: None,
    };
    let value = serde_json::to_value(view)?;
    assert!(value.get("methodology").is_none());
    assert!(value.get("layout").is_none());
    Ok(())
}

#[test]
fn compact_v3_rejects_panel_and_theme_contract_violations() {
    let payload = json!({
        "version": 3,
        "theme": "report-light",
        "themeControl": {
            "light": "report-light",
            "dark": "report-light",
            "default": "automatic"
        },
        "panels": [
            ["Bad_Id", "  ", {"t": "Title only"}],
            ["duplicate", "Same", {"s": "one"}],
            ["duplicate", "Same", {"s": "two"}]
        ]
    });
    let report = validate_report(&payload);
    let errors = report
        .errors
        .iter()
        .map(|finding| format!("{}: {}", finding.path, finding.message))
        .collect::<Vec<_>>()
        .join("\n");
    for expected in [
        "$.themeControl: fields 'theme' and 'themeControl' are mutually exclusive",
        "$.themeControl.dark: field 'dark' has unsupported value",
        "$.themeControl.default: field 'default' has unsupported value",
        "$.panels[0][0]: panel id must be a safe lower-kebab-case slug",
        "$.panels[0][1]: panel label must not be empty or whitespace",
        "$.panels[0][2]: panel content must include non-empty report content",
        "$.panels[2][0]: duplicate panel id 'duplicate'",
    ] {
        assert!(
            errors.contains(expected),
            "missing {expected:?} in\n{errors}"
        );
    }
    assert!(report.warnings.iter().any(|finding| {
        finding.path == "$.panels[2][1]" && finding.message == "duplicate panel label 'Same'"
    }));
}

#[test]
fn aggregate_panel_limits_include_global_content_and_methodology() {
    let payload = json!({
        "version": 3,
        "m": [["Global", 1]],
        "md": [["abc"]],
        "panels": [
            [
                "one",
                "One",
                {
                    "info": "def",
                    "m": [["Panel", 2]],
                    "a": [["i", "Synthetic alert"]],
                    "md": [["jkl"]],
                    "v": [["o", 0, {"info": "ghi"}]]
                }
            ],
            ["two", "Two", {"s": "content"}]
        ],
        "d": [["data", [["value", "n"]], [[1]]]]
    });
    let options = ValidationOptions {
        limits: Limits {
            max_panels: 1,
            max_metrics: 1,
            max_views: 0,
            max_alerts: 0,
            max_markdown_sections: 1,
            max_total_markdown_chars: 8,
            ..Limits::default()
        },
    };
    let report = validate_report_with_options(&payload, &options);
    let messages = report
        .errors
        .iter()
        .map(|finding| format!("{}: {}", finding.path, finding.message))
        .collect::<Vec<_>>()
        .join("\n");
    for expected in [
        "panels count 2 exceeds max 1",
        "total metrics count 2 exceeds max 1",
        "total views count 1 exceeds max 0",
        "total alerts count 1 exceeds max 0",
        "total markdown sections count 2 exceeds max 1",
        "total markdown length 12 chars exceeds max 8",
    ] {
        assert!(
            messages.contains(expected),
            "missing {expected:?} in\n{messages}"
        );
    }
}

#[test]
fn normalized_panel_limits_are_aggregate() {
    let mut payload = normalized_v3_payload();
    payload["metrics"] = json!([{"label": "Global", "value": 1}]);
    payload["markdown"] = json!([{"content": "abc"}]);
    payload["panels"][0]["metrics"] = json!([{"label": "Panel", "value": 2}]);
    payload["panels"][0]["methodology"] = json!("def");
    payload["panels"][0]["views"][0]["methodology"] = json!("ghi");

    let options = ValidationOptions {
        limits: Limits {
            max_metrics: 1,
            max_total_markdown_chars: 8,
            ..Limits::default()
        },
    };
    let report = agent_ui_render_core::validate_normalized_report_with_options(&payload, &options);
    let messages = report
        .errors
        .iter()
        .map(|finding| format!("{}: {}", finding.path, finding.message))
        .collect::<Vec<_>>()
        .join("\n");
    for expected in [
        "total metrics count 2 exceeds max 1",
        "total markdown length 9 chars exceeds max 8",
    ] {
        assert!(
            messages.contains(expected),
            "missing {expected:?} in\n{messages}"
        );
    }
}

#[test]
fn nested_unsafe_content_retains_its_panel_path() {
    let payload = json!({
        "version": 3,
        "panels": [
            ["safe", "Safe", {"info": "<script>alert(1)</script>"}]
        ]
    });
    let report = validate_report(&payload);
    assert!(report.errors.iter().any(|finding| {
        finding.path == "$.panels[0][2].info" && finding.message.contains("unsafe UI/code content")
    }));
}

#[test]
fn v3_view_metadata_is_outermost_only() {
    let mut payload = compact_v3_payload();
    payload["panels"][0][2]["v"] = json!([
        [
            "layer",
            [
                ["ln", 0, 0, [1], {"info": "nested metadata is forbidden"}]
            ],
            {"t": "Layer", "info": "Outer method", "span": "full"}
        ]
    ]);
    let report = validate_report(&payload);
    assert!(report.errors.iter().any(|finding| {
        finding.path == "$.panels[0][2].v[0]"
            && finding.message.contains("unsupported chart option 'info'")
    }));

    payload["panels"][0][2]["v"] = json!([
        ["b", 0, 0, [1], {"class": "wide"}]
    ]);
    let report = validate_report(&payload);
    assert!(report.errors.iter().any(|finding| {
        finding.path == "$.panels[0][2].v[0][4].class"
            && finding
                .message
                .contains("unsupported legacy view option 'class'")
    }));

    payload["panels"][0][2]["v"] = json!([
        ["o", 0, {"info": 42}]
    ]);
    let report = validate_report(&payload);
    assert!(report.errors.iter().any(|finding| {
        finding.path == "$.panels[0][2].v[0][2].info"
            && finding.message == "option 'info' must be a string"
    }));
}

#[test]
fn v3_static_html_expands_all_panels_and_methodology() -> Result<(), Box<dyn Error>> {
    let mut report = normalize_report(&compact_v3_payload())?.input;
    report.markdown.push(domain::MarkdownSection {
        title: Some("Global narrative".to_owned()),
        content: "# Global detail".to_owned(),
    });
    report.panels[0].markdown.push(domain::MarkdownSection {
        title: Some("Panel narrative".to_owned()),
        content: "# Panel detail".to_owned(),
    });

    let html = render_static_html(&report);
    assert!(html.contains("data-theme=\"report-light\""));
    assert!(html.contains("class=\"card report-toc\""));
    assert!(html.contains("href=\"#panel-overview\""));
    assert!(html.contains("href=\"#panel-trend\""));
    assert!(html.contains("href=\"#panel-records\""));
    let overview = html.find("id=\"panel-overview\"").expect("overview panel");
    let trend = html.find("id=\"panel-trend\"").expect("trend panel");
    let records = html.find("id=\"panel-records\"").expect("records panel");
    assert!(overview < trend && trend < records);
    assert!(html.contains("<h2>Global narrative</h2>"));
    assert!(html.contains("<h3>Global detail</h3>"));
    assert!(html.contains("<h3>Panel narrative</h3>"));
    assert!(html.contains("<h4>Panel detail</h4>"));
    assert!(html.contains("<h3>Coverage</h3>"));
    assert_eq!(
        html.matches("<details class=\"methodology-content\" open>")
            .count(),
        3
    );
    assert_eq!(html.matches("<footer class=\"footer\">").count(), 1);
    assert!(!html.contains("<script"));

    let mut configured_light = report.clone();
    configured_light
        .theme_control
        .as_mut()
        .expect("theme control")
        .light = "executive-clean".to_owned();
    assert!(render_static_html(&configured_light).contains("data-theme=\"executive-clean\""));

    let mut fixed = report;
    fixed.theme_control = None;
    fixed.theme = Some("executive-clean".to_owned());
    assert!(render_static_html(&fixed).contains("data-theme=\"executive-clean\""));
    Ok(())
}

#[test]
fn v3_rich_html_selects_bundles_for_nested_advanced_views() -> Result<(), Box<dyn Error>> {
    let lite: Report = serde_json::from_value(normalized_v3_payload())?;
    let lite_html = render_vue_html_shell(&lite);
    assert!(!lite_html.contains("External Vega resource blocked"));
    assert!(!lite_html.contains("'unsafe-eval'"));

    let full = normalize_report(&compact_v3_payload())?.input;
    let full_html = render_vue_html_shell(&full);
    assert!(full_html.contains("External Vega resource blocked"));
    assert!(full_html.contains("'unsafe-eval'"));
    Ok(())
}

#[test]
fn v3_renderers_escape_closing_script_payloads() -> Result<(), Box<dyn Error>> {
    let mut report: Report = serde_json::from_value(normalized_v3_payload())?;
    let dangerous = "</script><script>injected()</script>";
    report.panels[0].summary = Some(dangerous.to_owned());

    let rich = render_vue_html_shell(&report);
    assert!(rich.contains(r"\u003c/script\u003e\u003cscript\u003einjected()\u003c/script\u003e"));
    assert!(!rich.contains("</script><script>injected()"));

    let static_html = render_static_html(&report);
    assert!(static_html.contains("&lt;/script&gt;&lt;script&gt;injected()&lt;/script&gt;"));
    assert!(!static_html.contains("<script>injected()"));
    Ok(())
}

#[test]
fn v1_and_v2_stay_closed_to_v3_fields() {
    for version in [1, 2] {
        for (field, value) in [
            ("panels", json!([["one", "One", {"s": "content"}]])),
            (
                "themeControl",
                json!({
                    "light": "report-light",
                    "dark": "technical-dark",
                    "default": "light"
                }),
            ),
        ] {
            let payload = json!({"version": version, field: value});
            let report = validate_report(&payload);
            assert!(report.errors.iter().any(|finding| {
                finding.path == format!("$.{field}")
                    && finding.message == format!("unknown field '{field}'")
            }));
            let schema = if version == 1 {
                schema_validator(COMPACT_SCHEMA).expect("v1 schema")
            } else {
                schema_validator(COMPACT_V2_SCHEMA).expect("v2 schema")
            };
            assert!(!schema.is_valid(&payload));
            let normalized = normalize_report(&payload)
                .expect("legacy normalizer remains available")
                .input;
            assert!(normalized.theme_control.is_none());
            assert!(normalized.panels.is_empty());
        }
    }
}
