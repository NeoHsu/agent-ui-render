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
        }
    }
}
