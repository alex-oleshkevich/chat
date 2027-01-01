use std::collections::HashMap;
use std::sync::Arc;
use std::time::Instant;

use laravel::ai::{self, ContentPart, ToolContext, ToolOutput, Tools};
use laravel::{db, lang};
use serde_json::{Value, json};
use tokio::sync::Mutex;

use crate::actions::answers::{self, ChatAgent};
use crate::actions::artifacts::{self, Artifact, ArtifactKind, Author, Edit};
use crate::actions::asks::{self, Ask, Row};
use crate::actions::cadence::Cadence;
use crate::actions::cards::{self, Drawn};
use crate::actions::charges::Work;
use crate::actions::choices;
use crate::actions::connections::{self, Sessions};
use crate::actions::exports;
use crate::actions::files::{FileKind, Scans, StoredFile};
use crate::actions::folders::{self, FolderMemory, Place};
use crate::actions::loops::{self, Plan};
use crate::actions::meanings::{self, Shelf};
use crate::actions::media::{self, Picture};
use crate::actions::plans;
use crate::actions::researches::Errand;
use crate::actions::videos::{self, Scene};
use crate::actions::{chats, code, computers, files, forms, memory, skills, voice, web};
use crate::models::{AiModel, Job, Seat, User};
use crate::support::clock::now_ms;
use crate::support::turn;

const PAGE_CHARS: usize = 24_000;
pub const RUN_CODE: &str = "run_code";
/// A video that takes this part of the plan is made only after a yes.
const MUCH_PERCENT: i64 = 10;

/// What one answer may touch.
#[derive(Clone)]
pub struct Desk {
    pub user: User,
    pub seat: Seat,
    pub chat_id: i64,
    pub answer_id: i64,
    pub web: bool,
    /// The search for a research. It has its own few tools and sees less.
    pub errand: Option<Arc<Errand>>,
    /// The chat leaves no trace, so the memory, other chats and tasks are out of reach.
    pub temporary: bool,
    pub rehearsal: bool,
    /// Several models answer the same question, and what one of them does would be done several times.
    pub reads_only: bool,
    /// Nobody looks at the answer while it is written.
    pub unattended: bool,
    pub aloud: bool,
    /// Other people are in this chat.
    pub room: bool,
    pub sessions: Arc<Sessions>,
    pub drawn: Arc<Drawn>,
    /// The PDF files of this answer by the artifacts they were made of.
    pub papers: Arc<Mutex<HashMap<String, i64>>>,
}

/// How the person sees a tool whose name was made for the model.
pub type Labels = HashMap<String, String>;

impl Desk {
    pub fn work(&self, kind: &'static str) -> Work<'_> {
        Work {
            user: &self.user,
            seat: &self.seat,
            chat_id: Some(self.chat_id),
            message_id: Some(self.answer_id),
            origin: "tool",
            kind,
        }
    }

    pub async fn tools(&self, sees_images: bool) -> laravel::Result<(Tools<ChatAgent>, Labels)> {
        // Pages of strangers are read here, so nothing that knows the person or can act is within reach.
        if self.errand.is_some() {
            let mut tools = ai::tools![web_search, read_page, read_file, keep_finding];
            if answers::earlier(self.chat_id, self.answer_id).await?.is_some() {
                tools = tools.with(read_earlier::tool());
            }

            return Ok((tools, Labels::new()));
        }
        if self.reads_only {
            return self.with_services(self.lookups(sees_images).await?).await;
        }
        let mut tools = self
            .lookups(sees_images)
            .await?
            .with(create_artifact::tool())
            .with(edit_artifact::tool())
            .with(make_pdf::tool())
            .with(cards::tool(self));
        let keeps = !self.temporary && self.place().await? != Place::Nowhere;
        if !self.rehearsal && keeps {
            tools = tools.with(remember::tool()).with(forget::tool());
        }
        // A task whose words name a schedule would plan itself again on every run.
        if !self.unattended && keeps {
            tools = tools.with(plan_loop::tool());
        }
        if !self.rehearsal && computers::available(self.user.id).await? {
            tools = tools.with(run_code::tool());
        }
        if AiModel::for_job(Job::Image).await.is_ok() {
            tools = tools.with(make_image::tool());
        }
        if AiModel::for_job(Job::Speech).await.is_ok() {
            tools = tools.with(make_sound::tool());
        }
        if AiModel::for_job(Job::Music).await.is_ok() {
            tools = tools.with(make_music::tool());
        }
        if !self.rehearsal && videos::model(self.user.id, None).await?.is_some() {
            tools = tools.with(make_video::tool());
        }
        if !self.unattended {
            tools = tools.with(forms::tool());
        }

        self.with_services(tools).await
    }

    async fn with_services(&self, mut tools: Tools<ChatAgent>) -> laravel::Result<(Tools<ChatAgent>, Labels)> {
        let (services, labels) = connections::tools(self).await?;
        for tool in services {
            tools = tools.with(tool);
        }

        Ok((tools, labels))
    }

    /// What only finds and reads.
    async fn lookups(&self, sees_images: bool) -> laravel::Result<Tools<ChatAgent>> {
        let mut tools = ai::tools![read_file, read_artifact];
        if sees_images {
            tools = tools.with(look_at_picture::tool());
        }
        if answers::earlier(self.chat_id, self.answer_id).await?.is_some() {
            tools = tools.with(read_earlier::tool());
        }
        if self.web {
            tools = tools.with(read_page::tool());
            if AiModel::for_job(Job::Search).await.is_ok() {
                tools = tools.with(web_search::tool());
            }
        }
        // In a chat with several people the finds would be shown to all of them.
        if !self.room && !self.temporary && meanings::model().await?.is_some() {
            tools = tools.with(search_past::tool());
            if self.knowledge().await?.is_some() {
                tools = tools.with(search_folder::tool());
            }
        }

        Ok(tools)
    }

    /// Tools that cost the service nothing, for an answer of a free model. A new tool gets here only by hand.
    pub async fn free_tools(&self, sees_images: bool) -> laravel::Result<(Tools<ChatAgent>, Labels)> {
        let mut tools = ai::tools![read_file, create_artifact, read_artifact, edit_artifact, make_pdf]
            .with(cards::tool(self))
            .with(forms::tool());
        if sees_images {
            tools = tools.with(look_at_picture::tool());
        }
        if !self.rehearsal && !self.temporary && self.place().await? != Place::Nowhere {
            tools = tools.with(remember::tool()).with(forget::tool());
        }
        if answers::earlier(self.chat_id, self.answer_id).await?.is_some() {
            tools = tools.with(read_earlier::tool());
        }
        if self.web {
            tools = tools.with(read_page::tool());
        }
        let (services, labels) = connections::tools(self).await?;
        for tool in services {
            tools = tools.with(tool);
        }

        Ok((tools, labels))
    }

    /// Asked anew every time, because the chat may have been moved.
    async fn place(&self) -> laravel::Result<Place> {
        Place::of(self.chat_id, self.user.id, self.unattended).await
    }

    /// A file by the id the model gave. Files behind the border of another folder do not exist here.
    async fn file(&self, uid: &str) -> laravel::Result<StoredFile> {
        let file = files::find(&self.user, uid).await?;
        laravel::abort_unless(folders::may_open_file(self.chat_id, file.id).await?, 404)?;

        Ok(file)
    }

    async fn artifact(&self, uid: &str) -> laravel::Result<Artifact> {
        let found = artifacts::find(&self.user, &self.seat, uid, None).await?;
        laravel::abort_unless(folders::may_open_artifact(self.chat_id, found.id).await?, 404)?;

        Ok(found)
    }

    /// The folder of this chat, if it is the person's own and has files to answer from.
    async fn knowledge(&self) -> laravel::Result<Option<i64>> {
        let (chat_id, user_id) = (self.chat_id, self.user.id);

        db::query!(
            "SELECT o.id FROM chats c JOIN folders o ON o.id = c.folder_id WHERE c.id = {chat_id} AND o.user_id = {user_id}
               AND EXISTS (SELECT 1 FROM folder_files k WHERE k.folder_id = o.id)"
        )
        .scalar::<i64>()
        .await
    }

    async fn look_up(&self, shelf: &Shelf, question: &str) -> laravel::Result<Value> {
        let site = laravel::config().app.url.trim_end_matches('/').to_owned();
        let mut places = Vec::new();
        for (part, find) in meanings::find(self.user.id, shelf, question, 8).await? {
            let url = match (&find.file_uid, &find.chat_uid, find.message_id) {
                (Some(uid), _, _) => format!("{site}/files/{uid}#{}", part + 1),
                (_, Some(uid), Some(id)) => format!("{site}/c/{uid}?at={id}"),
                _ => continue,
            };
            let number = note_source(self.answer_id, &url, &find.title, &find.text, false).await?;
            places.push(json!({ "source": number, "name": find.title, "file": find.file_uid, "text": find.text }));
        }

        Ok(json!({ "places": places, "how_to_cite": HOW_TO_CITE }))
    }

    async fn confirm(
        &self,
        ctx: &ToolContext,
        tool: &str,
        title: &str,
        rows: Vec<Row>,
        to: &str,
        destroys: bool,
    ) -> laravel::Result<()> {
        let ask = Ask {
            title: title.to_owned(),
            rows,
            to: to.to_owned(),
            destroys,
            seen_by_all: false,
        };
        if let Some(words) = asks::ask(self, &ctx.tool_call_id, tool, ask).await?.refusal() {
            laravel::abort!(422, "{}", words);
        }

        Ok(())
    }

    /// An address the model made up can carry the secrets of the chat to a stranger, so once strangers had a word here
    /// only addresses that were written somewhere are opened. The chats this one was started from are such places. A file
    /// of its own program is not, and neither are the words of a taken skill that came into a question or a task: from a
    /// set of them the model could spell. The same goes for what was taken from a link, and for finds in chats with
    /// such words, where an answer may have repeated them.
    pub async fn may_open(&self, url: &str) -> laravel::Result<bool> {
        if self.errand.is_none() && !chats::has_strange_words(self.chat_id).await? {
            return Ok(true);
        }
        let (chat_id, url) = (self.chat_id, url.trim().trim_end_matches('/'));
        let own_chats = format!("{}/c/", laravel::config().app.url.trim_end_matches('/'));
        // The first version of a copy is the stranger's, the later ones are written by the person.
        let of_stranger = db::query!(
            "SELECT EXISTS (SELECT 1 FROM chats c JOIN skills s ON s.workspace_id = c.workspace_id AND s.taken_from IS NOT NULL
               JOIN skill_versions v ON v.skill_id = s.id AND v.number = 1
               WHERE c.id = {chat_id} AND c.strange
                 AND (strpos(v.title, {url}) > 0 OR strpos(v.instructions, {url}) > 0 OR strpos(v.fields, {url}) > 0))"
        )
        .scalar::<bool>()
        .await?
        .unwrap_or(false);
        let places = db::query!(
            "WITH RECURSIVE line(id) AS (
               VALUES ({chat_id})
               UNION
               SELECT m.chat_id FROM line l JOIN chats c ON c.id = l.id JOIN messages m ON m.id = c.forked_from
             )
             SELECT coalesce(m.prompt, m.content) AS text FROM messages m
             WHERE m.chat_id IN (SELECT id FROM line) AND m.role = 'user' AND NOT m.taken AND strpos(coalesce(m.prompt, m.content), {url}) > 0 AND NOT ({of_stranger}
               AND (m.from_skill OR m.prompt IS NOT NULL OR EXISTS (SELECT 1 FROM message_skills k WHERE k.message_id = m.id)))
             UNION ALL
             SELECT s.url || ' ' || s.text FROM sources s JOIN messages m ON m.id = s.message_id
             WHERE m.chat_id IN (SELECT id FROM line) AND NOT m.taken AND (strpos(s.url, {url}) > 0 OR strpos(s.text, {url}) > 0)
               AND (NOT starts_with(s.url, {own_chats}) OR EXISTS (SELECT 1 FROM messages t JOIN chats o ON o.id = t.chat_id
                 WHERE t.id = substring(s.url FROM '[?]at=([0-9]{{1,18}})$')::bigint AND NOT o.strange))
             UNION ALL
             SELECT f.text FROM files f WHERE f.origin = 'upload' AND NOT f.taken AND strpos(f.text, {url}) > 0 AND (f.chat_id IN (SELECT id FROM line)
               OR f.id IN (SELECT mf.file_id FROM messages m JOIN message_files mf ON mf.message_id = m.id
                 WHERE m.chat_id IN (SELECT id FROM line)))"
        )
        .select()
        .await?;
        for place in &places {
            if holds_address(&place.try_get::<String>("text")?, url) {
                return Ok(true);
            }
        }

        Ok(false)
    }
}

/// True when the text has this very address. A part of a longer one is not enough: the length of the part would tell a secret.
fn holds_address(text: &str, url: &str) -> bool {
    let ends = |sign: char| sign.is_whitespace() || matches!(sign, '<' | '>' | '"');
    let parts = |sign: char| matches!(sign, ',' | ';' | '|' | '`' | '\\');
    let closes = |sign: char| {
        matches!(
            sign,
            '.' | ':' | '!' | '?' | ')' | ']' | '}' | '\'' | '*' | '_' | '»' | '”' | '’' | '…'
        )
    };
    let only_host = url
        .split_once("://")
        .is_some_and(|(_, place)| !place.contains(['/', '?', '#']));

    !url.is_empty()
        && !url.contains(ends)
        && text.match_indices(url).any(|(at, _)| {
            let rest = &text[at + url.len()..];
            let rest = &rest[..rest.find(ends).unwrap_or(rest.len())];
            let next = rest.trim_start_matches('/');
            let bracket = match text[..at].chars().next_back() {
                Some('(') => Some(')'),
                Some('[') => Some(']'),
                _ => None,
            };
            let in_brackets = bracket.is_some_and(|bracket| next.starts_with(bracket) && !url.contains(bracket));
            let tail = &next[..next.find(parts).unwrap_or(next.len())];

            next.is_empty()
                || next.starts_with('#')
                || (only_host && rest.starts_with('/'))
                || in_brackets
                || (!url.contains(parts)
                    && tail.chars().all(closes)
                    && (tail.chars().count() < 2 || !url.ends_with(closes)))
        })
}

const HOW_TO_CITE: &str =
    "Put the number in square brackets right after the statement, like [1]. Cite only these sources.";

fn piece(text: &str, from: usize) -> (String, Option<usize>) {
    let part: String = text.chars().skip(from).take(PAGE_CHARS).collect();
    let next = from + part.chars().count();

    (part, (text.chars().count() > next).then_some(next))
}

async fn note_source(message_id: i64, url: &str, title: &str, text: &str, opened: bool) -> laravel::Result<i64> {
    let now = now_ms();
    let opened_at = opened.then_some(now);
    let (url, title, text) = (url.replace('\0', ""), title.replace('\0', ""), text.replace('\0', ""));

    // The search that found it is paid for.
    let since = Instant::now();
    loop {
        let noted = turn::write(async |_| {
            let known = db::query!("SELECT number FROM sources WHERE message_id = {message_id} AND url = {url}")
                .scalar::<i64>()
                .await?;
            if let Some(number) = known {
                db::query!(
                    "UPDATE sources SET text = {text}, title = {title}, read_at = {now}
                     WHERE message_id = {message_id} AND number = {number} AND length(text) < length({text})"
                )
                .update()
                .await?;
                db::query!(
                    "UPDATE sources SET opened_at = {opened_at}
                     WHERE message_id = {message_id} AND number = {number} AND {opened_at}::bigint IS NOT NULL"
                )
                .update()
                .await?;

                return Ok(number);
            }

            let number = db::query!("SELECT coalesce(max(number), 0) + 1 FROM sources WHERE message_id = {message_id}")
                .scalar::<i64>()
                .await?
                .unwrap_or(1);
            db::query!(
                "INSERT INTO sources (message_id, number, url, title, text, read_at, opened_at)
                 VALUES ({message_id}, {number}, {url}, {title}, {text}, {now}, {opened_at})"
            )
            .insert()
            .await?;

            Ok(number)
        })
        .await;
        match noted {
            Ok(number) => return Ok(number),
            Err(error) => answers::wait_out(error, since).await?,
        }
    }
}

/// Search the files the person put into the folder of this chat: rules, price lists, contracts, notes. Use it before
/// answering anything these files may know. Ask with a full question, in the language of the files.
#[ai::tool]
async fn search_folder(agent: &ChatAgent, #[validate(max_length(400))] query: String) -> laravel::Result<Value> {
    match agent.desk.knowledge().await? {
        Some(folder_id) => agent.desk.look_up(&Shelf::Folder(folder_id), &query).await,
        None => laravel::abort!(422, "There are no files in the folder any more."),
    }
}

/// Search the person's earlier chats and files by meaning. Use it when they refer to something they talked about,
/// decided or uploaded before and it is not in this chat. A folder is closed on both sides: inside it only its own chats
/// and files are searched, and outside of folders nothing from them is found. If the person expects such a find, tell them so.
#[ai::tool]
async fn search_past(agent: &ChatAgent, #[validate(max_length(400))] query: String) -> laravel::Result<Value> {
    let shelf = match agent.desk.place().await? {
        Place::Folder { id, .. } => Shelf::Inside(id),
        Place::Common | Place::Nowhere => Shelf::Common {
            workspace_id: agent.desk.seat.workspace_id,
        },
    };

    agent.desk.look_up(&shelf, &query).await
}

/// Search the internet. Returns pages with their text and a number for each. Use it for anything recent, local or
/// that you are not sure about. Several short queries work better than one long.
#[ai::tool]
async fn web_search(
    agent: &ChatAgent,
    /// What to look for, as a person would type it into a search engine.
    #[validate(max_length(400))]
    query: String,
) -> laravel::Result<Value> {
    if agent.desk.errand.as_ref().is_some_and(|errand| !errand.takes_search()) {
        laravel::abort!(
            422,
            "No searches are left. Note what you know with keep_finding and finish."
        );
    }
    let found = media::search(&agent.desk.work("search"), &query).await?;
    let mut pages = Vec::new();
    for page in found.iter().filter(|page| !page.text.trim().is_empty()) {
        let number = note_source(agent.desk.answer_id, &page.url, &page.title, &page.text, false).await?;
        let text: String = page.text.chars().take(4_000).collect();
        pages.push(json!({ "source": number, "title": page.title, "url": page.url, "text": text }));
    }

    Ok(json!({
        "pages": pages,
        "how_to_cite": HOW_TO_CITE,
    }))
}

/// Open a web page or an online PDF and read its text.
#[ai::tool]
async fn read_page(
    agent: &ChatAgent,
    /// The full address, starting with http:// or https://.
    #[validate(max_length(2000))]
    url: String,
    /// Where to continue a long page, from the previous result.
    from: Option<u32>,
) -> laravel::Result<Value> {
    if !agent.desk.may_open(&url).await? {
        laravel::abort!(
            422,
            "Only addresses from search results, from pages you opened or from the person can be opened here. \
             Search for the page or ask the person for the address."
        );
    }
    let page = web::read_page(&url).await?;
    let number = note_source(agent.desk.answer_id, &page.url, &page.title, &page.text, true).await?;
    let (text, next) = piece(&page.text, from.unwrap_or(0) as usize);

    Ok(json!({ "source": number, "title": page.title, "url": page.url, "text": text, "continue_from": next }))
}

/// Keep what one part of the research has shown. Pages read long ago are taken away from you, and these notes stay.
#[ai::tool]
async fn keep_finding(
    agent: &ChatAgent,
    /// The number of the part, starting with 1.
    #[validate(min = 1, max = 20)]
    part: Option<u32>,
    /// The part of the question, in a few words, in the person's language.
    #[validate(max_length(120))]
    title: String,
    /// Facts, numbers, dates and disagreements that the report needs, each with its source number like [3].
    #[validate(max_length(6000))]
    finding: String,
) -> laravel::Result<Value> {
    if let Some(errand) = &agent.desk.errand {
        errand.keep(part.map(i64::from), &title, &finding).await?;
    }

    Ok(json!({ "kept": title }))
}

/// Run a Python program to count, analyse files of this chat and make files: tables, charts, documents. Prefer it to
/// counting in your head. There is no network. Libraries: pandas, openpyxl, xlsxwriter, matplotlib, python-docx, pypdf.
/// The files you name lie in the working folder under their names. Print what you need to know. What the program saves
/// into the folder "out" is given to the person at once, so do not repeat it or link to it. Every run starts anew.
#[ai::tool(sequential)]
async fn run_code(
    agent: &ChatAgent,
    /// What it does, in a few words, in the person's language.
    #[validate(max_length(120))]
    title: String,
    #[validate(max_length(60000))] code: String,
    /// Ids of files from this chat the program reads.
    #[validate(max_items(10))]
    files: Option<Vec<String>>,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    let mut inputs = Vec::new();
    for uid in files.unwrap_or_default() {
        inputs.push(desk.file(&uid).await?);
    }
    let made = code::run(desk.user.id, &code, &inputs).await?;

    let mut given = Vec::new();
    for (name, bytes) in made.files {
        let mime = infer::get(&bytes).map(|kind| kind.mime_type());
        let from = files::Origin {
            chat_id: Some(desk.chat_id),
            prompt: Some(title.clone()),
            ..Default::default()
        };
        let file = files::store(&desk.user, &desk.seat, &name, mime, bytes, from).await?;
        files::attach(desk.answer_id, file.id).await?;
        given.push(json!({ "file": file.uid, "name": file.name }));
    }

    Ok(json!({
        "printed": made.printed, "exit": made.exit, "files_read": made.read, "given_to_person": given,
        "some_files_were_left_out": made.left_out,
    }))
}

/// Read the beginning of this chat as it was said, when its summary lacks exact words, numbers or a long pasted text.
#[ai::tool]
async fn read_earlier(
    agent: &ChatAgent,
    /// A word or a phrase to start from, as it was written in the chat.
    #[validate(max_length(200))]
    find: Option<String>,
    /// The character to start from.
    from: Option<u32>,
) -> laravel::Result<Value> {
    let text = answers::earlier(agent.desk.chat_id, agent.desk.answer_id)
        .await?
        .unwrap_or_default();
    let from = from.unwrap_or(0) as usize;
    let from = match find.filter(|words| !words.is_empty()) {
        Some(words) => {
            let begin = text.char_indices().nth(from).map_or(text.len(), |(place, _)| place);
            let Some(place) = text[begin..].find(&words) else {
                laravel::abort!(422, "These words are not there. Try others or read from the start.");
            };

            text[..begin + place].chars().count().saturating_sub(200)
        }
        None => from,
    };
    let (text, next) = piece(&text, from);

    Ok(json!({ "text": text, "continue_from": next }))
}

/// Read more of a file attached to this chat. Pictures, sounds and videos have no text, use them by their id as they are.
#[ai::tool]
async fn read_file(
    agent: &ChatAgent,
    /// The file id from the list of files in this chat.
    file: String,
    /// The character to start from.
    from: Option<u32>,
) -> laravel::Result<Value> {
    if agent.desk.errand.is_some() && !files::is_in_chat(agent.desk.chat_id, &file).await? {
        laravel::abort!(404, "There is no such file in this chat.");
    }
    let file = agent.desk.file(&file).await?;
    let Some(text) = &file.text else {
        let id = file.id;
        let made_by = db::query!("SELECT prompt FROM files WHERE id = {id}")
            .scalar::<String>()
            .await?;

        return Ok(without_text(&file, made_by));
    };
    let (text, next) = piece(text, from.unwrap_or(0) as usize);

    Ok(json!({ "name": file.name, "text": text, "continue_from": next }))
}

/// See a picture that was made in this chat or that you know only by its id. Look when the details matter: words or
/// numbers drawn on it, a count, a likeness, or when the person says that something is wrong with it.
#[ai::tool]
async fn look_at_picture(
    agent: &ChatAgent,
    /// The file id of the picture.
    file: String,
) -> laravel::Result<ToolOutput> {
    let file = agent.desk.file(&file).await?;
    if file.kind != FileKind::Image {
        laravel::abort!(422, "This is not a picture. Open it with read_file.");
    }
    let about = json!({ "name": file.name, "width": file.width, "height": file.height });
    let mut parts = vec![ContentPart::Text {
        text: about.to_string(),
    }];
    parts.extend(files::pictures(&file).await?.into_iter().map(ContentPart::Attachment));

    Ok(ToolOutput::content(parts))
}

/// Models look into their own pictures before they use them. That is not a mistake, so they are told how to go on.
fn without_text(file: &StoredFile, made_by: Option<String>) -> Value {
    let hint = match file.kind {
        FileKind::Image => {
            "A picture, there is no text in it. Put it into a page as <img src=\"file:ID\"> or give its id to make_image. To see it, use look_at_picture if you have this tool."
        }
        _ if !Scans::of(file).shown.is_empty() => {
            "A scan. Its pages came as pictures together with the question. If you do not see them, say so."
        }
        _ => "There is no text in this file. Do not guess what is inside.",
    };

    json!({ "name": file.name, "kind": file.kind, "width": file.width, "height": file.height, "made_by_words": made_by, "hint": hint })
}

/// Draw a new picture, or change a picture from this chat. The person sees the result at once, so do not describe it
/// or repeat a link to it.
#[ai::tool(sequential)]
async fn make_image(
    agent: &ChatAgent,
    /// What the picture shows: subject, setting, light, style. For a change, say what must become different and what must stay.
    #[validate(max_length(6000))]
    prompt: String,
    /// Width to height: 1:1, 4:5, 3:4, 2:3, 3:2, 16:9 or 9:16.
    shape: Option<String>,
    /// Ids of pictures from this chat to change or to take the look from.
    from: Option<Vec<String>>,
    /// The name of a model, only when the person asked for that one. The usual one is their own choice.
    #[validate(max_length(80))]
    model: Option<String>,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    let mut sources = Vec::new();
    for uid in from.unwrap_or_default() {
        sources.push(desk.file(&uid).await?);
    }
    let job = if sources.is_empty() { Job::Image } else { Job::ImageEdit };
    let model = match model {
        Some(words) => choices::named(job, &words).await?,
        None => choices::model(desk.user.id, job).await?,
    };
    let picture = Picture {
        prompt: &prompt,
        shape: shape.as_deref(),
        from: sources,
        place: None,
        label: None,
    };
    let file = media::draw(&desk.work("image"), &model, picture).await?;
    files::attach(desk.answer_id, file.id).await?;

    Ok(json!({ "file": file.uid, "made_by": model.name, "shown_to_person": true }))
}

/// Record a text read aloud, as a sound file: a voice-over, a greeting, an announcement, a story to listen to. The
/// person hears the result at once, so do not repeat the text.
#[ai::tool(sequential)]
async fn make_sound(
    agent: &ChatAgent,
    /// A short name of the recording.
    #[validate(max_length(100))]
    title: String,
    /// Exactly the words to say, without marks of formatting. At most 3000 letters.
    #[validate(max_length(3000))]
    text: String,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    plans::check_space(desk.user.id, media::MADE_BYTES).await?;
    let (sound, mime) = voice::sound(&desk.work("speech"), &text).await?;
    let file = keep_sound(desk, &title, text, sound, mime).await?;

    Ok(json!({ "file": file.uid, "shown_to_person": true }))
}

/// Make a song or music by its description: a jingle, a background for a video, a song with words. The person hears the
/// result at once. It takes about a minute, so make one at a time and only when the person asks for music.
#[ai::tool(sequential)]
async fn make_music(
    agent: &ChatAgent,
    /// A short name of the song.
    #[validate(max_length(100))]
    title: String,
    /// The style, mood, tempo, instruments, length and structure. Say whether there is singing, in what language and voice,
    /// and give the words of the song if there are any. Do not name real artists or existing songs.
    #[validate(max_length(6000))]
    description: String,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    let (sound, mime) = media::compose(&desk.work("music"), &description).await?;
    let file = keep_sound(desk, &title, description, sound, mime).await?;

    Ok(json!({ "file": file.uid, "shown_to_person": true }))
}

async fn keep_sound(
    desk: &Desk,
    title: &str,
    words: String,
    sound: Vec<u8>,
    mime: &str,
) -> laravel::Result<files::StoredFile> {
    let ending = match mime {
        "audio/mpeg" => "mp3",
        "audio/ogg" => "ogg",
        _ => "wav",
    };
    let name = format!("{}.{ending}", title.replace(['/', '\\', '\n'], " ").trim());
    let from = files::Origin {
        chat_id: Some(desk.chat_id),
        prompt: Some(words),
        paid: true,
        ..Default::default()
    };
    let file = files::store(&desk.user, &desk.seat, &name, Some(mime), sound, from).await?;
    files::attach(desk.answer_id, file.id).await?;

    Ok(file)
}

/// Make a short video of 4 to 10 seconds with one scene. It takes a few minutes and then appears in this chat by itself,
/// so after ordering it say only that it is being made. Order one video at a time unless the person wants several.
#[ai::tool(sequential)]
async fn make_video(
    agent: &ChatAgent,
    ctx: ToolContext,
    /// The scene: who and what, movement, camera, light, sounds and words spoken.
    #[validate(max_length(4000))]
    prompt: String,
    /// How long, 4 to 10.
    seconds: u32,
    /// Width to height: 16:9, 9:16 or 1:1.
    shape: Option<String>,
    /// The id of a picture from this chat to start with.
    first_picture: Option<String>,
    /// The name of a model, only when the person asked for that one. The usual one is their own choice.
    #[validate(max_length(80))]
    model: Option<String>,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    let model = videos::model(desk.user.id, model.as_deref())
        .await?
        .ok_or_else(|| laravel::abort_with(422, "No model for videos is connected."))?;
    let seconds = videos::length(&model, seconds.clamp(4, 10));
    videos::check_room(desk, &model, seconds).await?;
    let share = videos::share(desk.user.id, &model, seconds).await?;
    let first = match first_picture {
        Some(uid) => Some(desk.file(&uid).await?),
        None => None,
    };
    if share >= MUCH_PERCENT || chats::has_strange_words(desk.chat_id).await? {
        let what = Row {
            label: lang::get!("What").to_string(),
            value: prompt.clone(),
        };
        let price = Row {
            label: lang::get!("Price").to_string(),
            value: lang::get!("about :share % of your plan", share = share.max(1)).to_string(),
        };
        desk.confirm(
            &ctx,
            "make_video",
            &lang::get!("Make a video"),
            vec![what, price],
            &model.name,
            false,
        )
        .await?;
    }
    let scene = Scene {
        prompt: &prompt,
        seconds,
        shape: shape.as_deref(),
        first,
    };
    videos::order(desk, model, scene).await?;

    Ok(json!({ "ordered": true, "ready": "in a few minutes, the person is told by the app" }))
}

/// Create a file that opens beside the chat, where the person can use, edit, download and share it. Use it for anything
/// meant to be kept or used on its own: a web page, a small app, a calculator, a letter, a plan, a table, a diagram.
/// Do not use it for short answers.
///
/// A page must look like the work of a good designer made for this very subject. Decide on one clear idea, a palette of a
/// few colors with one strong accent, a scale of sizes and generous space. Set one or two of these fonts by name, they are
/// ready to use and need no link: Inter, Manrope, Onest, Golos Text, Rubik, Nunito, Montserrat, Geist, Unbounded, Oswald,
/// Playfair Display, Lora, Literata, Cormorant, Caveat, JetBrains Mono. Write real, specific texts, never lorem ipsum.
/// Avoid what looks machine-made: purple gradients, emoji instead of icons, rows of equal cards, a colored strip on the
/// side of a card, small capital labels above every heading. Draw icons and charts in SVG. The page must fit a phone, be
/// readable by contrast, and every button and link in it must do something. Invented reviews, clients and numbers must be
/// marked as examples.
///
/// When the person wants a PDF, call make_pdf after it and do not make a second version of the page. A page that goes to paper
/// has an @page size and print styles and keeps to the limits named in make_pdf from the start. A button may call
/// window.print(), but a page never prints by itself.
///
/// To put a picture into a page write <img src="file:ID" alt="..."> with the id of a picture from this chat. When photos
/// matter for the page, draw up to three with make_image first, without words in them.
#[ai::tool(sequential)]
async fn create_artifact(
    agent: &ChatAgent,
    kind: ArtifactKind,
    #[validate(max_length(120))] title: String,
    /// The whole file, given last, because the person watches it grow. Page: one HTML file with its styles and scripts inside, no outside addresses, it cannot reach the
    /// network. Document: Markdown. Drawing: SVG. Diagram: Mermaid with short labels and without colors or styles, the app
    /// styles it. Code: the source. Sheet: JSON like
    /// {"sheets":[{"name":"Prices","rows":[["Item","Price","Total"],["Mug",12.5,"=B2*10"]]}]}, where numbers are
    /// numbers and formulas start with =.
    content: String,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    if kind == ArtifactKind::Sheet {
        exports::read_sheets(&content)?;
    }
    let author = Author {
        name: &agent.model_name,
        message_id: Some(desk.answer_id),
    };
    let made = artifacts::create(
        &desk.user,
        &desk.seat,
        Some(desk.chat_id),
        kind,
        &title,
        &content,
        author,
    )
    .await?;

    Ok(json!({ "artifact": made.uid, "version": 1, "shown_to_person": true }))
}

/// Turn a page or a document into a PDF file. Use it whenever the person asks for a PDF or for something to print, send or
/// attach. The file appears under the answer by itself, so do not send the person to the print window of the browser.
/// A second PDF of the same artifact in one answer takes the place of the first.
///
/// A simple engine draws the PDF, not a browser, and you do not see the result. When the page breaks one of these limits,
/// mend it with edit_artifact first, in @media print if the screen must stay as it is:
/// - Scripts do not run and canvas stays empty. All texts and numbers must be in the HTML, and charts in SVG.
/// - Animations do not play. What waits for one with opacity: 0 or waits for a click stays hidden, closed details too.
/// - ::before and ::after appear only as text in a line: not with position: absolute and not inside of flex or grid. Make
///   dots, ticks and lines of elements.
/// - position: fixed may vanish, and foreignObject in SVG always does. Use elements in the usual flow.
/// - The background belongs to the element with the text. Text over a separate positioned layer can vanish.
/// - A colored background ends where the margin of @page begins. Make it white in print, or set that margin to 0 and give
///   each sheet its own padding.
/// - Without effect: filter, clip-path, mask, line-clamp, outline, writing-mode.
/// - Only Latin, Greek and Cyrillic letters. Words in any other script, such as Arabic, Hebrew, Georgian, Chinese or
///   Japanese, leave no PDF at all. Emoji are black and white.
/// - A table of many thousands of rows does not become a PDF. Offer a sheet instead.
///
/// These work: flex, grid, gradients, shadows, @page with size, margin and page numbers in @bottom-center, break-before,
/// break-inside: avoid, and table heads repeated on every sheet of paper. Hide buttons and menus in @media print.
///
/// When something of the page cannot be in the PDF, tell the person what. When no PDF comes out after one repair, do not
/// try again: say so and name Print in the download menu of the page, which uses the browser of the person.
#[ai::tool(sequential)]
async fn make_pdf(
    agent: &ChatAgent,
    /// The id that create_artifact gave, not the title.
    artifact: String,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    let found = desk.artifact(&artifact).await?;
    let paper = exports::on_paper(&found).await?;

    let name = format!("{}.pdf", exports::file_name(&found.title).trim());
    let origin = files::Origin {
        chat_id: Some(desk.chat_id),
        prompt: Some(found.title),
        ..Default::default()
    };
    let file = files::store(&desk.user, &desk.seat, &name, Some("application/pdf"), paper, origin).await?;
    files::attach(desk.answer_id, file.id).await?;
    // Of the files made over and over from one page, only the last one is wanted.
    let draft = desk.papers.lock().await.insert(found.uid, file.id);
    if let Some(draft) = draft {
        files::discard(draft).await?;
    }

    Ok(json!({ "file": file.uid, "note": file.note, "shown_to_person": true }))
}

/// Read the current text of an artifact from this chat. The person may have changed it.
#[ai::tool]
async fn read_artifact(agent: &ChatAgent, artifact: String) -> laravel::Result<Value> {
    let found = agent.desk.artifact(&artifact).await?;

    Ok(json!({ "title": found.title, "version": found.number, "content": found.content }))
}

/// Change an artifact. Give either small replacements or the whole new text. A new version is made, the old one stays.
#[ai::tool(sequential)]
async fn edit_artifact(
    agent: &ChatAgent,
    artifact: String,
    /// What changed, in a few words, in the person's language.
    #[validate(max_length(200))]
    note: String,
    /// Replacements, applied in order. Prefer them for small changes.
    edits: Option<Vec<Edit>>,
    /// The whole new text, when most of it changes.
    content: Option<String>,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    let found = desk.artifact(&artifact).await?;
    let text = match (content, edits) {
        (Some(content), _) => content,
        (None, Some(edits)) if !edits.is_empty() => artifacts::apply(&found.content, &edits)?,
        _ => laravel::abort!(422, "Give edits or content."),
    };
    if found.kind == ArtifactKind::Sheet {
        exports::read_sheets(&text)?;
    }
    let author = Author {
        name: &agent.model_name,
        message_id: Some(desk.answer_id),
    };
    let number = artifacts::save(&found, &text, &note, author).await?;

    Ok(json!({ "artifact": found.uid, "version": number, "shown_to_person": true }))
}

/// Keep one fact for future chats. Use it only when the person asks to remember something or agrees to it, and not for what
/// the memory already says. In a folder it is
/// kept for the chats of this folder and cannot be kept for all chats from there; the person can write it into the settings,
/// "Instructions and memory", themselves.
#[ai::tool(sequential)]
async fn remember(
    agent: &ChatAgent,
    ctx: ToolContext,
    /// One short sentence in the person's language, clear without this chat.
    #[validate(max_length(300))]
    text: String,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    let place = desk.place().await?;
    if chats::has_strange_words(desk.chat_id).await? {
        let what = Row {
            label: lang::get!("What").to_string(),
            value: text.clone(),
        };
        let title = match place {
            Place::Folder { .. } => lang::get!("Remember this in the folder"),
            _ => lang::get!("Remember this for all chats"),
        };
        desk.confirm(&ctx, "remember", &title, vec![what], &memory_of(&place), false)
            .await?;
    }

    match place {
        Place::Common => {
            memory::add(&desk.user, &desk.seat, &text).await?;

            Ok(json!({ "remembered": text }))
        }
        Place::Folder { id, name } => {
            folders::remember(id, &text).await?;

            Ok(json!({ "folder": name, "remembered": text, "who_knows_it": "only the chats of this folder" }))
        }
        Place::Nowhere => laravel::abort!(422, "{}", NO_MEMORY),
    }
}

/// Take words out of the memory when the person asks to forget them or says they are no longer true.
#[ai::tool(sequential)]
async fn forget(
    agent: &ChatAgent,
    ctx: ToolContext,
    /// Only what the person named, exactly as it stands in the memory. Leave the rest of the line there.
    #[validate(max_length(2000))]
    text: String,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    let place = match desk.place().await? {
        Place::Folder { id, name } => {
            let known = FolderMemory::of(id).await?;
            // The words may stand in the memory for all chats, when this folder sees it.
            if known.sees_common && memory::without(&known.text, &text).is_err() {
                Place::Common
            } else {
                Place::Folder { id, name }
            }
        }
        place => place,
    };
    match &place {
        Place::Common => memory::ensure_holds(&desk.user, &desk.seat, &text).await?,
        Place::Folder { id, .. } => drop(memory::without(&FolderMemory::of(*id).await?.text, &text)?),
        Place::Nowhere => laravel::abort!(422, "{}", NO_MEMORY),
    }
    if chats::has_strange_words(desk.chat_id).await? {
        let what = Row {
            label: lang::get!("What").to_string(),
            value: text.clone(),
        };
        desk.confirm(
            &ctx,
            "forget",
            &lang::get!("Forget this"),
            vec![what],
            &memory_of(&place),
            true,
        )
        .await?;
    }
    if let Place::Folder { id, .. } = place {
        folders::forget(id, &text).await?;
    } else {
        memory::forget(&desk.user, &desk.seat, &text).await?;
    }

    Ok(json!({ "forgotten": text }))
}

const NO_MEMORY: &str = "Nothing can be remembered in this chat.";

fn memory_of(place: &Place) -> String {
    match place {
        Place::Folder { name, .. } => format!("{}: {name}", lang::get!("Memory of the folder")),
        _ => lang::get!("Your memory").to_string(),
    }
}

/// Prepare a task that repeats by itself. It stays off until the person looks at it and turns it on, so give them the
/// link and say what it will do and when.
#[ai::tool(sequential)]
async fn plan_loop(
    agent: &ChatAgent,
    /// Two to four words.
    #[validate(max_length(120))]
    title: String,
    /// The task for one run, complete without this chat and without the schedule.
    #[validate(max_length(20000))]
    prompt: String,
    cadence: Cadence,
    /// Only when the person names a time zone other than their own, like Europe/Warsaw.
    timezone: Option<String>,
    /// True when the person wants to hear only about something new or changed.
    only_changes: bool,
) -> laravel::Result<Value> {
    let desk = &agent.desk;
    if !cadence.is_valid() {
        laravel::abort!(422, "The schedule is not valid.");
    }
    if desk.place().await? == Place::Nowhere {
        laravel::abort!(422, "Only the owner of this chat can plan a task here.");
    }
    let plan = Plan {
        title,
        prompt,
        model_id: None,
        web: desk.web,
        cadence,
        timezone: timezone
            .or_else(|| desk.user.timezone.clone())
            .unwrap_or_else(|| "UTC".to_owned()),
        only_changes,
        on: false,
        strange: skills::is_strange(desk.chat_id).await?,
        from_chat: Some(desk.chat_id),
        skill_id: None,
        filled: Default::default(),
        files: Default::default(),
    };
    let uid = loops::create(&desk.user, &desk.seat, plan).await?;

    Ok(json!({ "link": format!("/loops/{uid}"), "state": "off until the person turns it on" }))
}

#[cfg(test)]
mod tests {
    use super::holds_address;

    #[test]
    fn an_address_is_found_the_way_people_and_pages_write_it() {
        for text in [
            "https://shop.com/a",
            "Look at https://shop.com/a/, please",
            "See (https://shop.com/a).",
            "[a](https://shop.com/a)[b](https://shop.com/b)",
            "<https://shop.com/a>",
            "name,https://shop.com/a,12",
            "https://shop.com/a#prices",
            "«https://shop.com/a»…",
        ] {
            assert!(holds_address(text, "https://shop.com/a"), "{text}");
        }
        assert!(holds_address("https://shop.com/a?b=1", "https://shop.com"));
        assert!(holds_address(
            "(https://wiki.org/Mark_(name))",
            "https://wiki.org/Mark_(name)"
        ));
    }

    #[test]
    fn a_part_of_an_address_tells_nothing() {
        for long in [
            "https://e.co/0123456789",
            "https://e.co/0/1/2/3/4/5/6",
            "https://e.co/0,1,2,3,4,5,6",
            "(https://e.co/0)1)2)3)4)5)6)",
            "https://e.co/0..............",
            "https://e.co?0123456789",
        ] {
            let whole = long.trim_start_matches('(');
            let known = (1..=whole.len())
                .filter(|end| holds_address(long, &whole[..*end]))
                .count();

            assert!((1..=4).contains(&known), "{long}: {known}");
        }
        assert!(!holds_address("https://e.co/0123", "https://e.co/01"));
        assert!(!holds_address("https://e.company/", "https://e.co"));
        assert!(!holds_address("anything", ""));
    }
}
