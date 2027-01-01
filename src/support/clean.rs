use serde_json::Value;

/// Postgres takes no text with the character of code 0 and reads no JSON with it.
pub fn without_nul(value: Value) -> Value {
    match value {
        Value::String(text) => Value::String(text.replace('\0', "")),
        Value::Array(values) => values.into_iter().map(without_nul).collect(),
        Value::Object(fields) => Value::Object(
            fields
                .into_iter()
                .map(|(key, value)| (key, without_nul(value)))
                .collect(),
        ),
        other => other,
    }
}
