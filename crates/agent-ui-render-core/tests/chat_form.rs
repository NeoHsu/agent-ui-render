use agent_ui_render_core::validate::validate_chat_form;
use serde_json::{Value, json};

fn check_field(field: Value) -> bool {
    validate_chat_form(&json!({"title": "Input", "fields": [field]})).is_ok()
}

#[test]
fn inputs_are_data_not_an_action_surface() {
    for field in [
        json!({"label":"City", "type":"text", "required":true}),
        json!({"label":"Other", "type":"textarea", "initial":"No stairs"}),
        json!({"label":"Drive", "type":"switch", "initial":false}),
        json!({"label":"Walk", "type":"checkbox", "initial":true}),
        json!({"label":"Date", "type":"date", "initial":"2000-02-29"}),
        json!({"label":"Dates", "type":"dateRange", "initial":["2028-02-29", "2028-02-29"]}),
        json!({"label":"Stay", "type":"radio", "options":["Inn","Hotel"], "initial":"Inn"}),
        json!({"label":"Food", "type":"multi", "options":["A","B"], "initial":["B","A"]}),
    ] {
        assert!(check_field(field.clone()), "{field}");
    }
    for field in [
        json!({"label":"City", "type":"text", "submit":"https://example.com"}),
        json!({"label":"City", "type":"text", "initial":"<iframe>"}),
        json!({"label":"Drive", "type":"switch", "initial":"false"}),
        json!({"label":"Date", "type":"date", "initial":"1900-02-29"}),
        json!({"label":"Date", "type":"date", "initial":"2027-04-31"}),
        json!({"label":"Date", "type":"date", "initial":"2027-2-10"}),
        json!({"label":"Time", "type":"dateRange", "initial":["2026-02-01","2026-01-01"]}),
        json!({"label":"Stay", "type":"radio", "options":["A"], "initial":"B"}),
        json!({"label":"Food", "type":"multi", "options":["A"], "initial":["A","A"]}),
        json!({"label":"Name", "type":"text", "options":["A"]}),
        json!({"label":"Name", "type":"text", "max":10}),
        json!({"label":"Drive", "type":"switch", "options":null}),
        json!({"label":"Rate", "type":"slider", "min":0, "max":5, "step":null, "initial":1}),
        json!({"label":"Amount", "type":"number", "min":0, "step":0.5, "initial":1.2}),
        json!({"label":"Rate", "type":"slider", "min":0, "max":5}),
        json!({"label":"Rate", "type":"slider", "min":0, "max":5, "initial":6}),
        json!({"label":"Run", "type":"script"}),
    ] {
        assert!(!check_field(field.clone()), "{field}");
    }
}

#[test]
fn growth_binds_only_distinct_compatible_controls() {
    let form = json!({
        "title":"預測", "fields":[
            {"type":"number","label":"USD","initial":0},
            {"type":"slider","label":"Rate","min":-100,"max":100,"step":0.1,"initial":-1.2},
            {"type":"select","label":"Months","options":["6","12"],"initial":"6"}
        ],
        "preview":{"kind":"growth","base":0,"rate":1,"months":2,"unit":"USD"}
    });
    assert_eq!(validate_chat_form(&form), Ok(()));
    for (path, value) in [
        ("/fields/0/initial", json!(-1)),
        ("/fields/2/options/1", json!("61")),
        ("/preview", Value::Null),
        ("/preview/base", json!(2)),
        ("/preview/rate", json!(0)),
        ("/preview/months", json!(999)),
        ("/preview/unit", json!("")),
        ("/preview/kind", json!("custom")),
    ] {
        let mut bad = form.clone();
        *bad.pointer_mut(path).expect("test path must exist") = value;
        assert!(validate_chat_form(&bad).is_err(), "{path}");
    }
}

#[test]
fn filter_checks_the_entire_source_including_rows_after_the_visible_preview() {
    let mut form = json!({
        "title":"Filters", "fields":[
            {"type":"multi","label":"Product","options":["A","B"]},
            {"type":"dateRange","label":"Dates"}
        ],
        "preview":{"kind":"filter","unit":"USD","category":0,"range":1,
            "rows":vec![json!(["2026-10-28","A",-10]);500]}
    });
    assert_eq!(validate_chat_form(&form), Ok(()));
    form["preview"]["rows"][499][1] = json!("C");
    assert!(validate_chat_form(&form).is_err());
    form["preview"]["rows"][499] = json!(["2026-10-28", "B", 0]);
    form["preview"]["range"] = json!(0);
    assert!(validate_chat_form(&form).is_err());
}
