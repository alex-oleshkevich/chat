use std::collections::HashSet;

use laravel::ai::Schema;
use laravel::prelude::*;
use laravel::{db, lang, str};
use serde::{Deserialize, Serialize};

use crate::actions::charges::Work;
use crate::actions::small;
use crate::models::{Role, Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Schema)]
#[serde(rename_all = "snake_case")]
pub enum FieldKind {
    /// One line.
    Line,
    /// Several lines.
    Text,
    /// One of the options.
    Choice,
    /// A picture or a document.
    File,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Schema)]
pub struct Field {
    /// A short name, in the person's language.
    pub label: String,
    pub kind: FieldKind,
    pub required: bool,
    // Not `serde(default)`: models are told that such a field may be null, and a null cannot be read back.
    /// Only for a choice, otherwise empty.
    pub options: Vec<String>,
}

/// What a person writes to make or change a skill.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Schema)]
pub struct Draft {
    /// Two or three words.
    pub title: String,
    /// One line about what it gives.
    pub about: String,
    /// The work itself, step by step, for the model.
    pub instructions: String,
    pub fields: Vec<Field>,
}

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Skill {
    #[serde(skip)]
    pub id: i64,
    pub uid: String,
    pub title: String,
    pub about: String,
    pub instructions: String,
    #[db(json)]
    pub fields: Vec<Field>,
    pub number: i64,
    pub shared: bool,
    pub mine: bool,
    pub author: String,
    pub updated_at: i64,
    /// Another person wrote it, and this is a copy.
    #[serde(skip)]
    pub taken: bool,
}

impl Skill {
    fn draft(&self) -> Draft {
        Draft {
            title: self.title.clone(),
            about: self.about.clone(),
            instructions: self.instructions.clone(),
            fields: self.fields.clone(),
        }
    }
}

#[derive(Clone, Debug, Serialize, db::FromRow)]
pub struct Version {
    pub number: i64,
    pub title: String,
    pub about: String,
    pub instructions: String,
    #[db(json)]
    pub fields: Vec<Field>,
    pub author: String,
    pub created_at: i64,
}

fn check(draft: &Draft) -> laravel::Result<()> {
    let named = !draft.title.trim().is_empty() && !draft.instructions.trim().is_empty();
    let fields = draft.fields.len() <= 12
        && draft.fields.iter().all(|field| {
            !field.label.trim().is_empty()
                && field.label.chars().count() <= 200
                && field.options.iter().map(|option| option.chars().count()).sum::<usize>() <= 5_000
                && (field.kind != FieldKind::Choice || field.options.len() > 1)
        });
    // A filled form is kept by the labels of its fields.
    let labels: HashSet<&str> = draft.fields.iter().map(|field| field.label.trim()).collect();
    if !named || !fields || labels.len() < draft.fields.len() || draft.instructions.chars().count() > 20_000 {
        laravel::abort!(
            422,
            "{}",
            lang::get!("Give the skill a name, instructions and complete fields.")
        );
    }

    Ok(())
}

pub async fn all(user: &User, seat: &Seat) -> laravel::Result<Vec<Skill>> {
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    db::query!(
        "SELECT s.id, s.uid, v.title, v.about, v.instructions, v.fields, v.number, s.shared, s.user_id = {user_id} AS mine,
           u.name AS author, s.updated_at, s.taken_from IS NOT NULL AS taken
         FROM skills s JOIN users u ON u.id = s.user_id JOIN skill_versions v ON v.skill_id = s.id
           AND v.number = (SELECT max(number) FROM skill_versions WHERE skill_id = s.id)
         WHERE s.workspace_id = {workspace_id} AND s.deleted_at IS NULL AND (s.user_id = {user_id} OR s.shared)
         ORDER BY s.user_id = {user_id} DESC, s.updated_at DESC"
    )
    .select_as()
    .await
}

pub async fn find(user: &User, seat: &Seat, uid: &str) -> laravel::Result<Skill> {
    all(user, seat)
        .await?
        .into_iter()
        .find(|skill| skill.uid == uid)
        .or_abort(404)
}

/// The author changes a skill, and so do those who manage the workspace when it is shared.
pub fn may_change(skill: &Skill, seat: &Seat) -> laravel::Result<()> {
    laravel::abort_unless(skill.mine || (skill.shared && seat.role != Role::Member), 403)
}

/// A skill made from a chat that followed another person's skill is a retelling of it, so it keeps that mark.
pub async fn create(user: &User, seat: &Seat, draft: &Draft, strange_chat: Option<&str>) -> laravel::Result<String> {
    check(draft)?;
    let (uid, now) = (str::ulid().to_string().to_lowercase(), now_ms());
    let (user_id, workspace_id) = (user.id, seat.workspace_id);

    turn::write(async |_| {
        let id = db::query!(
            "INSERT INTO skills (uid, workspace_id, user_id, taken_from, created_at, updated_at)
             VALUES ({uid}, {workspace_id}, {user_id}, {strange_chat}, {now}, {now}) RETURNING id"
        )
        .insert_returning_id()
        .await?
        .or_abort(500)?;

        write(id, draft, &user.name).await
    })
    .await?;

    Ok(uid)
}

pub async fn save(user: &User, skill: &Skill, draft: &Draft) -> laravel::Result<()> {
    check(draft)?;
    if skill.draft() == *draft {
        return Ok(());
    }

    turn::write(async |_| write(skill.id, draft, &user.name).await).await
}

pub async fn write(id: i64, draft: &Draft, author: &str) -> laravel::Result<()> {
    let (now, fields) = (now_ms(), serde_json::to_string(&draft.fields)?);

    db::query!(
        "INSERT INTO skill_versions (skill_id, number, title, about, instructions, fields, author, created_at)
         SELECT {id}, coalesce(max(number), 0) + 1, {draft.title}, {draft.about}, {draft.instructions}, {fields}, {author}, {now}
         FROM skill_versions WHERE skill_id = {id}"
    )
    .insert()
    .await?;
    db::query!("UPDATE skills SET updated_at = {now} WHERE id = {id}")
        .update()
        .await?;

    Ok(())
}

pub async fn versions(id: i64) -> laravel::Result<Vec<Version>> {
    db::query!(
        "SELECT number, title, about, instructions, fields, author, created_at FROM skill_versions WHERE skill_id = {id} ORDER BY number DESC"
    )
    .select_as()
    .await
}

/// Remembers which skill a question used, in the version of that moment.
pub async fn attach(message_id: i64, skill: &Skill) -> laravel::Result<()> {
    let (id, number) = (skill.id, skill.number);

    db::query!("INSERT INTO message_skills (message_id, skill_id, number) VALUES ({message_id}, {id}, {number})")
        .insert()
        .await?;
    if skill.taken {
        db::query!("UPDATE chats SET strange = true WHERE id = (SELECT chat_id FROM messages WHERE id = {message_id})")
            .update()
            .await?;
    }

    Ok(())
}

/// True once the chat has followed a skill that another person wrote.
pub async fn is_strange(chat_id: i64) -> laravel::Result<bool> {
    let strange = db::query!("SELECT strange FROM chats WHERE id = {chat_id}")
        .scalar::<bool>()
        .await?;

    Ok(strange.unwrap_or(false))
}

pub async fn of_message(message_id: i64) -> laravel::Result<Option<String>> {
    db::query!(
        "SELECT v.instructions FROM message_skills s JOIN skill_versions v ON v.skill_id = s.skill_id AND v.number = s.number
         WHERE s.message_id = {message_id}"
    )
    .scalar::<String>()
    .await
}

const FROM_CHAT: &str = "You turn a finished chat into a reusable skill: a short instruction another chat can follow with \
     new material. Describe the way of working the person settled on, including the corrections they made: steps, tone, \
     length, format, what to avoid. Never copy names, numbers, addresses or other contents of this chat: whatever changes \
     from case to case becomes a field. Give at most five fields; a field without which the result would be invented is \
     required. In the instructions say that a missing optional field must be left out and never guessed. Write everything \
     in the language of the person.";

pub async fn from_chat(work: &Work<'_>, chat_id: i64) -> laravel::Result<Draft> {
    let head = db::query!("SELECT head_id FROM chats WHERE id = {chat_id}")
        .scalar::<i64>()
        .await?;
    let mut transcript = String::new();
    for row in db::query!(
        "WITH RECURSIVE path(id, parent_id, depth) AS (
           SELECT id, parent_id, 0 FROM messages WHERE id = {head}
           UNION ALL
           SELECT m.id, m.parent_id, p.depth + 1 FROM path p JOIN messages m ON m.id = p.parent_id WHERE p.depth < 24
         )
         SELECT m.role, substr(m.content, 1, 6000) AS content FROM path p JOIN messages m ON m.id = p.id ORDER BY p.depth DESC"
    )
    .select()
    .await?
    .iter()
    {
        let (role, content): (String, String) = (row.try_get("role")?, row.try_get("content")?);
        transcript.push_str(&format!("<{role}>\n{content}\n</{role}>\n"));
    }

    small::ask::<Draft>(work, FROM_CHAT, &transcript).await
}

fn word(text: impl ToString) -> String {
    text.to_string()
}

fn skill(title: impl ToString, about: impl ToString, instructions: &str, fields: Vec<Field>) -> Draft {
    Draft {
        title: title.to_string(),
        about: about.to_string(),
        instructions: instructions.to_owned(),
        fields,
    }
}

/// Skills everyone may add to their own list. The first ones are offered on the page of a new chat.
pub fn ready_made() -> Vec<Draft> {
    let line = |label: String, required| Field {
        label,
        kind: FieldKind::Line,
        required,
        options: Vec::new(),
    };
    let text = |label: String| Field {
        label,
        kind: FieldKind::Text,
        required: true,
        options: Vec::new(),
    };
    let file = |label: String, required| Field {
        label,
        kind: FieldKind::File,
        required,
        options: Vec::new(),
    };

    vec![
        skill(
            lang::get!("Reply to a letter"),
            lang::get!("What they want, by when, and your answer"),
            "The letter is in the attached photos or files, or in the text. First tell the person, in the person's language and \
             in at most four lines, who writes, what they want and by when. Quote the words of the letter about the date \
             exactly. If the time runs from the day the letter was received, say so and ask for that day. Then write the \
             reply in the language of the letter: say the decision in the first two sentences, answer every question of the \
             sender, stay polite and short. Never promise anything the person did not say. If a part of the letter cannot be \
             read, say which.",
            vec![
                file(word(lang::get!("Photo or file of the letter")), false),
                Field {
                    required: false,
                    ..text(word(lang::get!("Or its text")))
                },
                text(word(lang::get!("What to answer"))),
                Field {
                    label: word(lang::get!("Tone")),
                    kind: FieldKind::Choice,
                    required: false,
                    options: vec![
                        word(lang::get!("friendly")),
                        word(lang::get!("business")),
                        word(lang::get!("firm")),
                    ],
                },
            ],
        ),
        skill(
            lang::get!("Offer for a client"),
            lang::get!("A ready document with your prices"),
            "Write a commercial offer as a document in the language of the client. Begin with what the client wants, in one or \
             two sentences. Then give a table with the work or goods, quantity, price and sum, and the total under it, counted \
             exactly. Then the terms: time, payment, how long the offer is valid. Take prices and terms only from what the \
             person gave. Where something is missing, leave a visible gap in square brackets and list the gaps under the \
             document. Never invent a price, a discount or a promise.",
            vec![
                text(word(lang::get!("What the client wants"))),
                text(word(lang::get!("Your prices and terms"))),
                file(word(lang::get!("Price list")), false),
            ],
        ),
        skill(
            lang::get!("Short summary"),
            lang::get!("The main points of a long text"),
            "Summarize the material in the person's language. Start with one sentence that says the most important thing. Then \
             give at most seven points, each one short sentence. Keep numbers, dates and names exactly. End with what the \
             reader has to do, if anything. Do not add anything that is not in the material.",
            vec![text(word(lang::get!("Text or link")))],
        ),
        skill(
            lang::get!("Translation"),
            lang::get!("Natural text in another language"),
            "Translate the text so that it reads as if it was written in the target language. Keep names, numbers, formatting \
             and tone. After the translation list the doubtful places in one line each, only if there are any.",
            vec![
                text(word(lang::get!("Text"))),
                line(word(lang::get!("Into which language")), true),
            ],
        ),
        skill(
            lang::get!("Simpler words"),
            lang::get!("The same meaning, easy to read"),
            "Rewrite the text so that anyone understands it at the first reading: short sentences, usual words, active voice, \
             one thought in a paragraph. Keep the meaning, facts and tone. Return only the new text.",
            vec![text(word(lang::get!("Text")))],
        ),
        skill(
            lang::get!("Meeting notes"),
            lang::get!("Decisions, tasks and open questions"),
            "Turn the notes into three lists: decisions, tasks and open questions. For a task give who does it and by when; if \
             that was not said, write that it was not said. Do not invent people or dates.",
            vec![text(word(lang::get!("Notes or transcript")))],
        ),
        skill(
            lang::get!("Compare offers"),
            lang::get!("A table and an honest advice"),
            "Compare the offers in a table: one row for each property that matters to the person, one column for each offer. \
             Mark what an offer does not say. Under the table advise one of them in two sentences and name the main risk.",
            vec![
                file(word(lang::get!("Offers")), true),
                line(word(lang::get!("What matters most")), false),
            ],
        ),
    ]
}
