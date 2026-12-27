use std::collections::{HashMap, HashSet};

use laravel::ai::{Tool, ToolContext, ToolOutput};
use serde_json::{Value, json};

use crate::actions::answers::ChatAgent;

pub const TOOL: &str = "show_form";
const MOST_PARTS: usize = 80;
const MOST_CHARS: usize = 30_000;
const FIELDS: [&str; 5] = ["TextField", "CheckBox", "ChoicePicker", "Slider", "DateTimeInput"];
const OTHERS: [&str; 7] = ["Column", "Row", "List", "Card", "Text", "Divider", "Total"];

const ABOUT: &str = "Show the person a small form instead of asking several questions in words. Use it when you need two or more \
     answers that are easier to choose than to type: options, dates, numbers, yes or no. Fill in what you already know. Do not \
     use it for one simple question. The person's answers come as their next message, so finish your answer after this call.\n\
     The form is A2UI: a flat list of components that refer to each other by id. One has the id root, usually a Column.\n\
     Layout: Column, Row, List {children: [ids]}; Card {child: id}; Divider {}.\n\
     Text {text, variant: h3 | body | caption}.\n\
     TextField {label, value: {path}, variant: shortText | longText | number, placeholder, required}.\n\
     CheckBox {label, value: {path}, amount}.\n\
     ChoicePicker {label, options: [{label, value, hint, amount}], value: {path}, variant: mutuallyExclusive | multipleSelection}.\n\
     Slider {label, value: {path}, min, max, step, unit}.\n\
     DateTimeInput {label, value: {path}, enableDate, enableTime}.\n\
     Total {label, unit, base} adds up the amounts of everything chosen and is recalculated at once.\n\
     Every field writes to its own path like /place in data, where you may put starting values. The app adds the send button.";

fn schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "components": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": { "id": { "type": "string" }, "component": { "type": "string" } },
                    "required": ["id", "component"],
                    "additionalProperties": true
                }
            },
            "data": { "type": "object", "additionalProperties": true, "description": "Starting values by field." },
            "action": { "type": "string", "description": "The words on the send button, like Make the plan." }
        },
        "required": ["components"]
    })
}

pub fn tool() -> Tool<ChatAgent> {
    Tool::dynamic(TOOL, ABOUT, schema(), |_: ToolContext, input: Value| async move {
        if let Err(problem) = check(&input) {
            laravel::abort!(422, "{}", problem);
        }

        Ok(ToolOutput::text(
            "The form is on the screen, under your words. End your answer now and wait for the person.",
        ))
    })
}

fn children(part: &Value) -> Vec<&str> {
    part["child"]
        .as_str()
        .into_iter()
        .chain(
            part["children"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str),
        )
        .collect()
}

fn check(form: &Value) -> Result<(), String> {
    if form.to_string().len() > MOST_CHARS {
        return Err("The form is too large.".to_owned());
    }
    let parts = form["components"].as_array().ok_or("components must be a list.")?;
    if parts.is_empty() || parts.len() > MOST_PARTS {
        return Err(format!("Use 1 to {MOST_PARTS} components."));
    }

    let mut known: HashMap<&str, &Value> = HashMap::new();
    let mut paths = HashSet::new();
    for part in parts {
        let id = part["id"].as_str().ok_or("Every component needs an id.")?;
        let name = part["component"].as_str().unwrap_or_default();
        if FIELDS.contains(&name) {
            let path = part["value"]["path"]
                .as_str()
                .filter(|path| path.len() > 1 && path.starts_with('/'))
                .ok_or_else(|| format!("{id}: value must be {{\"path\": \"/name\"}}."))?;
            if !paths.insert(path) {
                return Err(format!("{id}: the path {path} is taken by another field."));
            }
            if part["label"].as_str().is_none_or(str::is_empty) {
                return Err(format!("{id}: a field needs a label."));
            }
            let options = part["options"].as_array();
            if name == "ChoicePicker"
                && options.is_none_or(|options| {
                    options.is_empty()
                        || options
                            .iter()
                            .any(|option| !option["label"].is_string() || !option["value"].is_string())
                })
            {
                return Err(format!("{id}: options need a label and a value, both words."));
            }
        } else if !OTHERS.contains(&name) {
            return Err(format!("{id}: there is no component {name:?}."));
        }
        if known.insert(id, part).is_some() {
            return Err(format!("The id {id} is used twice."));
        }
    }
    if paths.is_empty() {
        return Err("The form has no fields.".to_owned());
    }

    let (mut open, mut seen) = (vec!["root"], HashSet::new());
    while let Some(id) = open.pop() {
        let part = known
            .get(id)
            .ok_or_else(|| format!("There is no component with the id {id}."))?;
        if !seen.insert(id) {
            return Err(format!("{id} is placed twice."));
        }
        open.extend(children(part));
    }
    match known.keys().find(|id| !seen.contains(*id)) {
        Some(lost) => Err(format!("{lost} is not placed anywhere under root.")),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn field(id: &str, path: &str) -> Value {
        json!({ "id": id, "component": "TextField", "label": "City", "value": { "path": path } })
    }

    fn form(root: Value, rest: Vec<Value>) -> Value {
        let parts = [vec![root], rest].concat();

        json!({ "components": parts })
    }

    #[test]
    fn only_forms_that_can_be_drawn_pass() {
        let column = |ids: &[&str]| json!({ "id": "root", "component": "Column", "children": ids });

        assert_eq!(check(&form(column(&["a"]), vec![field("a", "/city")])), Ok(()));
        for broken in [
            form(column(&["a"]), vec![]),
            form(column(&["a", "root"]), vec![field("a", "/city")]),
            form(column(&["a"]), vec![field("a", "/city"), field("b", "/lost")]),
            form(column(&["a", "b"]), vec![field("a", "/city"), field("b", "/city")]),
            form(column(&["a"]), vec![json!({ "id": "a", "component": "Iframe" })]),
            form(column(&[]), vec![]),
        ] {
            assert!(check(&broken).is_err(), "{broken}");
        }
    }
}
