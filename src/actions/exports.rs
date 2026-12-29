use std::io::Cursor;
use std::ops::Range;

use docx_rs::{
    AbstractNumbering, Docx, IndentLevel, Level, LevelJc, LevelText, NumberFormat, Numbering, NumberingId, Paragraph,
    Run, RunFonts, SpecialIndentType, Start, Style, StyleType, Table, TableCell, TableRow,
};
use laravel::prelude::*;
use laravel::{db, lang};
use pulldown_cmark::{Event, HeadingLevel, LinkType, Options, Parser, Tag, TagEnd, TextMergeWithOffset};
use rust_xlsxwriter::Formula;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use typst_as_lib::TypstEngine;
use typst_as_lib::typst_kit_options::TypstKitFontOptions;

use crate::actions::artifacts::{self, Artifact, ArtifactKind};
use crate::actions::cards;
use crate::actions::chats::{self, MessageCard, SourceLink};
use crate::actions::forks;
use crate::support::jobs::Job;
use crate::support::paper;

const BULLETS: usize = 1;
const NUMBERS: usize = 2;
const MARKDOWN: Options = Options::ENABLE_TABLES
    .union(Options::ENABLE_STRIKETHROUGH)
    .union(Options::ENABLE_TASKLISTS);

#[derive(Debug, Serialize, Deserialize)]
pub struct Sheet {
    pub name: String,
    pub rows: Vec<Vec<Value>>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Sheets {
    pub sheets: Vec<Sheet>,
}

pub fn read_sheets(content: &str) -> laravel::Result<Sheets> {
    let book: Sheets = serde_json::from_str(content)
        .map_err(|error| laravel::abort_with(422, format!("The sheet is not valid: {error}")))?;
    if book.sheets.is_empty() {
        laravel::abort!(422, "Give at least one sheet.");
    }

    Ok(book)
}

async fn made(job: Job, content: String) -> laravel::Result<Vec<u8>> {
    if let Some(file) = job.run(async { Ok(content.into_bytes()) }).await? {
        return Ok(file);
    }

    laravel::abort!(
        422,
        "{}",
        lang::get!("This file could not be made. It may be too large.")
    )
}

/// What the formulas of every sheet gave, row by row, in the places of their cells.
pub type Counted = Vec<Vec<Vec<Value>>>;

pub async fn xlsx(content: String, counted: Counted) -> laravel::Result<Vec<u8>> {
    made(Job::Excel, serde_json::to_string(&(content, counted))?).await
}

/// A formula nobody has counted stays blank until a program for tables opens the file: a preview would show a false zero.
pub fn write_xlsx(content: &str, counted: &Counted) -> laravel::Result<Vec<u8>> {
    let bold = rust_xlsxwriter::Format::new().set_bold();
    let mut book = rust_xlsxwriter::Workbook::new();

    for (index, source) in read_sheets(content)?.sheets.iter().enumerate() {
        let sheet = book.add_worksheet();
        let name: String = source
            .name
            .replace(['[', ']', ':', '*', '?', '/', '\\'], " ")
            .chars()
            .take(31)
            .collect();
        if sheet.set_name(name.trim()).is_err() {
            sheet.set_name(format!("{}", index + 1))?;
        }
        for (row, cells) in source.rows.iter().enumerate() {
            let row = u32::try_from(row)?;
            for (column, cell) in cells.iter().enumerate() {
                let column = u16::try_from(column)?;
                match cell {
                    Value::Null => {}
                    Value::Number(number) => {
                        sheet.write(row, column, number.as_f64().unwrap_or_default())?;
                    }
                    Value::Bool(value) => {
                        sheet.write(row, column, *value)?;
                    }
                    Value::String(text) if text.starts_with('=') => {
                        let result = match counted
                            .get(index)
                            .and_then(|rows| rows.get(row as usize)?.get(usize::from(column)))
                        {
                            Some(Value::String(text)) => text.clone(),
                            Some(Value::Null) | None => String::new(),
                            Some(Value::Bool(value)) => value.to_string().to_uppercase(),
                            Some(value) => value.to_string(),
                        };
                        sheet.write_formula(row, column, Formula::new(text).set_result(result))?;
                    }
                    Value::String(text) if row == 0 => {
                        sheet.write_with_format(row, column, text, &bold)?;
                    }
                    Value::String(text) => {
                        sheet.write(row, column, text)?;
                    }
                    other => {
                        sheet.write(row, column, other.to_string())?;
                    }
                }
            }
        }
        sheet.set_freeze_panes(1, 0)?;
        sheet.autofit();
    }

    Ok(book.save_to_buffer()?)
}

pub fn file_name(title: &str) -> String {
    title
        .chars()
        .map(|letter| {
            if letter.is_control() || "/\\:*?\"<>|".contains(letter) {
                ' '
            } else {
                letter
            }
        })
        .take(100)
        .collect()
}

/// What a made thing becomes on a disk: its bytes and the ending of its name.
pub async fn artifact(artifact: &Artifact, format: &str) -> laravel::Result<(Vec<u8>, &'static str)> {
    let content = artifacts::dressed(artifact).await?;

    Ok(match (artifact.kind, format) {
        (ArtifactKind::Sheet, "json") => (content.into_bytes(), "json"),
        (ArtifactKind::Sheet, _) => (xlsx(content, Counted::new()).await?, "xlsx"),
        (ArtifactKind::Document, "docx") => (docx(content).await?, "docx"),
        (ArtifactKind::Document, "pdf") => (pdf(content).await?, "pdf"),
        (ArtifactKind::Document, _) => (content.into_bytes(), "md"),
        (ArtifactKind::Page, _) => (content.into_bytes(), "html"),
        (ArtifactKind::Drawing, _) => (content.into_bytes(), "svg"),
        (ArtifactKind::Diagram, _) => (content.into_bytes(), "mmd"),
        (ArtifactKind::Code, _) => (
            content.into_bytes(),
            if artifact.title.contains('.') { "" } else { "txt" },
        ),
    })
}

/// A file for the person to save. `ending` may be empty when the title already has one.
pub fn attachment(bytes: Vec<u8>, title: &str, ending: &str) -> Response {
    let mut name = file_name(title);
    if !ending.is_empty() {
        name = format!("{}.{ending}", name.trim());
    }
    let quoted: String = url::form_urlencoded::byte_serialize(name.as_bytes())
        .collect::<String>()
        .replace('+', "%20");

    bytes.into_response().with_headers([
        ("content-type", "application/octet-stream"),
        ("content-disposition", &format!("attachment; filename*=UTF-8''{quoted}")),
        ("x-content-type-options", "nosniff"),
    ])
}

/// A page or a document on paper.
pub async fn on_paper(artifact: &Artifact) -> laravel::Result<Vec<u8>> {
    match artifact.kind {
        ArtifactKind::Page => paper::of(artifacts::dressed(artifact)).await,
        ArtifactKind::Document => pdf(artifacts::dressed(artifact).await?).await,
        _ => laravel::abort!(422, "Only a page or a document can become a PDF."),
    }
}

pub async fn pdf(markdown: String) -> laravel::Result<Vec<u8>> {
    made(Job::Pdf, markdown).await
}

pub fn draw_pdf(markdown: &str) -> laravel::Result<Vec<u8>> {
    let source = format!("{PDF_STYLE}{}", typst(markdown));
    let engine = TypstEngine::builder()
        .main_file(source)
        .search_fonts_with(TypstKitFontOptions::default().include_system_fonts(false))
        .build();
    let paper = engine
        .compile()
        .output
        .map_err(|error| laravel::abort_with(500, format!("the document does not compile: {error}")))?;

    typst_pdf::pdf(&paper, &typst_pdf::PdfOptions::default())
        .map_err(|error| laravel::abort_with(500, format!("the document cannot be saved: {error:?}")))
}

const PDF_STYLE: &str = r##"#set page(paper: "a4", margin: (x: 22mm, y: 20mm), numbering: "1")
#set text(font: "Libertinus Serif", size: 11pt)
#set par(leading: 0.7em, spacing: 1.1em)
#set table(stroke: 0.5pt + luma(200), inset: 6pt)
#show heading: set block(above: 1.4em, below: 0.8em)
#show raw: set text(font: "DejaVu Sans Mono", size: 9pt)
#show link: set text(fill: rgb("#2b59f5"))
"##;

// Every text goes in as a string literal, so nothing in it can act as Typst code.
fn typst(markdown: &str) -> String {
    let literal = |text: &str| {
        format!(
            "#\"{}\";",
            text.replace('\\', "\\\\").replace('"', "\\\"").replace('\n', "\\n")
        )
    };
    let mut out = String::new();
    let mut code: Option<String> = None;

    for event in Parser::new_ext(markdown, MARKDOWN) {
        match event {
            Event::Text(text) if code.is_some() => {
                if let Some(code) = &mut code {
                    code.push_str(&text);
                }
            }
            Event::Text(text) | Event::Html(text) | Event::InlineHtml(text) => out.push_str(&literal(&text)),
            Event::Code(text) => out.push_str(&format!("#raw({});", literal(&text).trim_matches(['#', ';']))),
            Event::SoftBreak | Event::HardBreak => out.push_str("#linebreak();"),
            Event::Rule => out.push_str("\n#line(length: 100%, stroke: 0.5pt + luma(200));\n"),
            Event::TaskListMarker(done) => out.push_str(&literal(if done { "[x] " } else { "[ ] " })),
            Event::Start(tag) => match tag {
                Tag::Heading { level, .. } => out.push_str(&format!("\n#heading(level: {})[", level as u8)),
                Tag::Paragraph => out.push_str("\n#par["),
                Tag::BlockQuote(_) => out.push_str("\n#quote(block: true)["),
                Tag::CodeBlock(_) => code = Some(String::new()),
                Tag::List(Some(start)) => out.push_str(&format!("\n#enum(start: {start},")),
                Tag::List(None) => out.push_str("\n#list("),
                Tag::Item => out.push('['),
                Tag::Table(columns) => out.push_str(&format!("\n#table(columns: {}, ", columns.len())),
                Tag::TableHead => out.push_str("table.header("),
                Tag::TableCell => out.push('['),
                Tag::Strong => out.push_str("#strong["),
                Tag::Emphasis => out.push_str("#emph["),
                Tag::Strikethrough => out.push_str("#strike["),
                Tag::Link { dest_url, .. } if dest_url.starts_with("http") => {
                    out.push_str(&format!("#link({})[", literal(&dest_url).trim_matches(['#', ';'])));
                }
                Tag::Link { .. } | Tag::Image { .. } => out.push_str("#emph["),
                _ => {}
            },
            Event::End(tag) => match tag {
                TagEnd::Heading(_) | TagEnd::Paragraph | TagEnd::BlockQuote(_) => out.push_str("];\n"),
                TagEnd::CodeBlock => {
                    let text = code.take().unwrap_or_default();
                    out.push_str(&format!(
                        "\n#raw(block: true, {});\n",
                        literal(&text).trim_matches(['#', ';'])
                    ));
                }
                TagEnd::List(_) | TagEnd::Table => out.push_str(");\n"),
                TagEnd::Item | TagEnd::TableCell => out.push_str("],"),
                TagEnd::TableHead => out.push_str("),"),
                TagEnd::Strong | TagEnd::Emphasis | TagEnd::Strikethrough | TagEnd::Link | TagEnd::Image => {
                    out.push_str("];");
                }
                _ => {}
            },
            _ => {}
        }
    }

    out
}

pub async fn docx(markdown: String) -> laravel::Result<Vec<u8>> {
    made(Job::Word, markdown).await
}

pub fn write_docx(markdown: &str) -> laravel::Result<Vec<u8>> {
    let mut document = Docx::new()
        .default_fonts(RunFonts::new().ascii("Calibri").hi_ansi("Calibri").cs("Calibri"))
        .default_size(22)
        .add_abstract_numbering(list(BULLETS, "bullet", "•"))
        .add_abstract_numbering(list(NUMBERS, "decimal", "%1."))
        .add_numbering(Numbering::new(BULLETS, BULLETS));
    for (level, size) in [(1, 36), (2, 30), (3, 26), (4, 24)] {
        document = document.add_style(
            Style::new(format!("Heading{level}"), StyleType::Paragraph)
                .name(format!("heading {level}"))
                .size(size)
                .bold(),
        );
    }

    let mut writer = Writer {
        document,
        paragraph: Paragraph::new(),
        started: false,
        bold: 0,
        italic: 0,
        strike: 0,
        code: false,
        lists: Vec::new(),
        next_numbering: NUMBERS,
        quote: false,
        rows: Vec::new(),
        cells: Vec::new(),
        in_table: false,
        link: None,
    };
    for event in Parser::new_ext(markdown, MARKDOWN) {
        writer.take(event);
    }
    writer.finish_paragraph();

    let mut bytes = Cursor::new(Vec::new());
    writer.document.build().pack(&mut bytes)?;

    Ok(bytes.into_inner())
}

fn list(id: usize, format: &str, text: &str) -> AbstractNumbering {
    (0..4).fold(AbstractNumbering::new(id), |numbering, depth| {
        let text = text.replace('1', &(depth + 1).to_string());
        let level = Level::new(
            depth,
            Start::new(1),
            NumberFormat::new(format),
            LevelText::new(text),
            LevelJc::new("left"),
        );
        let indent = i32::try_from(depth + 1).unwrap_or(1) * 420;

        numbering.add_level(level.indent(Some(indent), Some(SpecialIndentType::Hanging(320)), None, None))
    })
}

struct Writer {
    document: Docx,
    paragraph: Paragraph,
    started: bool,
    bold: u8,
    italic: u8,
    strike: u8,
    code: bool,
    lists: Vec<usize>,
    next_numbering: usize,
    quote: bool,
    rows: Vec<TableRow>,
    cells: Vec<TableCell>,
    in_table: bool,
    link: Option<String>,
}

impl Writer {
    fn take(&mut self, event: Event<'_>) {
        match event {
            Event::Start(tag) => self.open(tag),
            Event::End(tag) => self.close(tag),
            Event::Text(text) if self.code => {
                for (index, line) in text.trim_end_matches('\n').split('\n').enumerate() {
                    if index > 0 {
                        self.finish_paragraph();
                    }
                    self.write(line, true);
                }
            }
            Event::Text(text) | Event::Html(text) | Event::InlineHtml(text) => self.write(&text, false),
            Event::Code(text) => self.write(&text, true),
            Event::SoftBreak | Event::HardBreak => self.write("\n", false),
            Event::Rule => self.finish_paragraph(),
            Event::TaskListMarker(done) => self.write(if done { "☑ " } else { "☐ " }, false),
            _ => {}
        }
    }

    fn open(&mut self, tag: Tag<'_>) {
        match tag {
            Tag::Heading { level, .. } => {
                self.finish_paragraph();
                let level = match level {
                    HeadingLevel::H1 => 1,
                    HeadingLevel::H2 => 2,
                    HeadingLevel::H3 => 3,
                    _ => 4,
                };
                self.style(&format!("Heading{level}"));
            }
            Tag::Paragraph if self.lists.is_empty() => {
                self.finish_paragraph();
                if self.quote {
                    self.paragraph = std::mem::take(&mut self.paragraph).indent(Some(420), None, None, None);
                }
            }
            Tag::BlockQuote(_) => self.quote = true,
            Tag::CodeBlock(_) => {
                self.finish_paragraph();
                self.code = true;
            }
            Tag::List(start) => {
                self.finish_paragraph();
                let id = if start.is_some() {
                    // Each numbered list gets its own numbering, or the second would continue the first.
                    self.next_numbering += 1;
                    let numbering = Numbering::new(self.next_numbering, NUMBERS);
                    self.document = std::mem::take(&mut self.document).add_numbering(numbering);
                    self.next_numbering
                } else {
                    BULLETS
                };
                self.lists.push(id);
            }
            Tag::Item => {
                self.finish_paragraph();
                let depth = self.lists.len().saturating_sub(1).min(3);
                if let Some(id) = self.lists.last() {
                    self.paragraph =
                        std::mem::take(&mut self.paragraph).numbering(NumberingId::new(*id), IndentLevel::new(depth));
                }
            }
            Tag::Table(_) => {
                self.finish_paragraph();
                self.in_table = true;
            }
            Tag::TableHead => self.bold += 1,
            Tag::Strong => self.bold += 1,
            Tag::Emphasis => self.italic += 1,
            Tag::Strikethrough => self.strike += 1,
            // A bare address is its own text.
            Tag::Link {
                link_type, dest_url, ..
            } if link_type != LinkType::Autolink => {
                self.link = Some(dest_url.to_string());
            }
            _ => {}
        }
    }

    fn close(&mut self, tag: TagEnd) {
        match tag {
            TagEnd::Heading(_) | TagEnd::Item => self.finish_paragraph(),
            TagEnd::Paragraph if self.lists.is_empty() => self.finish_paragraph(),
            TagEnd::BlockQuote(_) => self.quote = false,
            TagEnd::CodeBlock => {
                self.finish_paragraph();
                self.code = false;
            }
            TagEnd::List(_) => {
                self.lists.pop();
            }
            TagEnd::TableCell => {
                let paragraph = std::mem::take(&mut self.paragraph);
                self.started = false;
                self.cells.push(TableCell::new().add_paragraph(paragraph));
            }
            TagEnd::TableHead | TagEnd::TableRow => {
                if matches!(tag, TagEnd::TableHead) {
                    self.bold -= 1;
                }
                self.rows.push(TableRow::new(std::mem::take(&mut self.cells)));
            }
            TagEnd::Table => {
                self.in_table = false;
                let table = Table::new(std::mem::take(&mut self.rows));
                self.document = std::mem::take(&mut self.document)
                    .add_table(table)
                    .add_paragraph(Paragraph::new());
            }
            TagEnd::Strong => self.bold -= 1,
            TagEnd::Emphasis => self.italic -= 1,
            TagEnd::Strikethrough => self.strike -= 1,
            TagEnd::Link => {
                if let Some(address) = self.link.take().filter(|address| address.starts_with("http")) {
                    self.write(&format!(" ({address})"), false);
                }
            }
            _ => {}
        }
    }

    fn style(&mut self, name: &str) {
        self.paragraph = std::mem::take(&mut self.paragraph).style(name);
    }

    fn write(&mut self, text: &str, mono: bool) {
        let mut run = Run::new().add_text(text);
        if self.bold > 0 {
            run = run.bold();
        }
        if self.italic > 0 {
            run = run.italic();
        }
        if self.strike > 0 {
            run = run.strike();
        }
        if mono {
            run = run.fonts(RunFonts::new().ascii("Consolas").hi_ansi("Consolas"));
        }
        self.started = true;
        self.paragraph = std::mem::take(&mut self.paragraph).add_run(run);
    }

    fn finish_paragraph(&mut self) {
        let paragraph = std::mem::take(&mut self.paragraph);
        if std::mem::take(&mut self.started) && !self.in_table {
            self.document = std::mem::take(&mut self.document).add_paragraph(paragraph);
        }
    }
}

/// HTML that models put into tables and formulas. It cannot load or open anything.
const PLAIN_TAGS: [&str; 7] = ["<br>", "<br/>", "<br />", "<sub>", "</sub>", "<sup>", "</sup>"];

/// A page may talk the model into a link that carries away what it knows, so a report links only to its sources.
/// The result is parsed again by us and by programs we do not know, so with one strange address in it every word is
/// escaped: nothing that was a text may become a link next to what was taken away.
fn only_links_to(markdown: &str, sources: &[SourceLink]) -> String {
    let is_known = |url: &str| sources.iter().any(|source| source.url == url);
    let parser = Parser::new_ext(markdown, MARKDOWN);
    let mut notes: Vec<Range<usize>> = parser
        .reference_definitions()
        .iter()
        .filter(|(_, note)| !is_known(&note.dest))
        .map(|(_, note)| note.span.clone())
        .collect();
    notes.sort_by_key(|note| note.start);
    let events: Vec<_> = TextMergeWithOffset::new(parser.into_offset_iter()).collect();

    let mut in_code = false;
    let is_clean = events.iter().all(|(event, _)| match event {
        Event::Start(Tag::CodeBlock(_)) | Event::End(TagEnd::CodeBlock) => {
            in_code = !in_code;
            true
        }
        Event::Start(Tag::Link { dest_url, .. } | Tag::Image { dest_url, .. }) => is_known(dest_url),
        Event::Text(text) => in_code || strange_address(text, sources).is_none(),
        Event::Html(tag) | Event::InlineHtml(tag) => PLAIN_TAGS.contains(&tag.trim()),
        _ => true,
    });
    if is_clean && notes.is_empty() {
        return markdown.to_owned();
    }

    let mut words = String::with_capacity(markdown.len());
    let (mut copied, mut strange, mut in_code) = (0, None, false);
    for (event, range) in events {
        let is_text = matches!(event, Event::Text(_));
        let said = match event {
            Event::Start(Tag::CodeBlock(_)) | Event::End(TagEnd::CodeBlock) => {
                in_code = !in_code;
                continue;
            }
            Event::Start(Tag::Link { dest_url, .. } | Tag::Image { dest_url, .. })
                if strange.is_none() && !is_known(&dest_url) =>
            {
                strange = Some(range.end);
                String::new()
            }
            Event::End(TagEnd::Link | TagEnd::Image) if strange == Some(range.end) => {
                strange = None;
                continue;
            }
            Event::Text(text) if !in_code => literal(&text, sources),
            Event::Html(tag) | Event::InlineHtml(tag) if !PLAIN_TAGS.contains(&tag.trim()) => literal(&tag, sources),
            Event::Code(text) if strange.is_some() => literal(&text, sources),
            Event::SoftBreak | Event::HardBreak if strange.is_some() => " ".to_owned(),
            _ => continue,
        };
        // Words inside a link that is taken away are behind this place already.
        if range.start >= copied {
            let between = without(markdown, copied..range.start, &notes);
            // The mark that made the first letter a plain one is not a part of the text.
            add(
                &mut words,
                if is_text {
                    between.trim_end_matches('\\')
                } else {
                    &between
                },
            );
            copied = range.end;
        }
        add(&mut words, &said);
    }
    add(&mut words, &without(markdown, copied..markdown.len(), &notes));

    words
}

/// Two pieces of code side by side would become something else.
fn add(words: &mut String, more: &str) {
    if words.ends_with('`') && more.starts_with('`') {
        words.push(' ');
    }
    words.push_str(more);
}

fn without(markdown: &str, part: Range<usize>, notes: &[Range<usize>]) -> String {
    let mut kept = String::new();
    let mut from = part.start;
    for note in notes
        .iter()
        .filter(|note| note.start >= part.start && note.end <= part.end)
    {
        kept.push_str(&markdown[from..note.start]);
        from = note.end;
    }
    kept.push_str(&markdown[from..part.end]);

    kept
}

/// Markdown that shows exactly this text. Many programs make a link of a bare address, but not of code.
fn literal(text: &str, sources: &[SourceLink]) -> String {
    let (mut words, mut rest) = (String::with_capacity(text.len()), text);
    while let Some(address) = strange_address(rest, sources) {
        add(&mut words, &escape(&rest[..address.start]));
        let shown = rest[address.clone()].replace('`', "%60").replace('|', "%7C");
        add(&mut words, &format!("`{shown}`"));
        rest = &rest[address.end..];
    }
    add(&mut words, &escape(rest));

    words
}

fn escape(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    let mut begins = true;
    for letter in text.chars() {
        if matches!(letter, '\\' | '`' | '*' | '_' | '[' | ']' | '<' | '&' | '|' | '~')
            || (begins && matches!(letter, '(' | ':' | '#' | '+' | '-' | '=' | '>'))
        {
            escaped.push('\\');
        }
        escaped.push(letter);
        begins = letter == '\n';
    }

    escaped
}

/// The first address in a text that is not one of the sources.
fn strange_address(text: &str, sources: &[SourceLink]) -> Option<Range<usize>> {
    const CLOSING: [char; 16] = [
        '.', ',', ';', ':', '!', '?', ')', ']', '}', '\'', '"', '*', '_', '»', '”', '…',
    ];
    // Only ASCII letters change, so the places stay the same.
    let lower = text.to_ascii_lowercase();
    let mut from = 0;
    loop {
        let (at, mark) = ["://", "www."]
            .into_iter()
            .filter_map(|mark| Some((from + lower[from..].find(mark)?, mark)))
            .min()?;
        let scheme = |letter: char| letter.is_ascii_alphanumeric() || matches!(letter, '+' | '-' | '.');
        let start = if mark == "://" {
            from + text[from..at].trim_end_matches(scheme).len()
        } else {
            at
        };
        let end = text[at..]
            .find(|letter: char| letter.is_whitespace() || matches!(letter, '<' | '>'))
            .map_or(text.len(), |length| at + length);
        let address = text[start..end].trim_end_matches(CLOSING);
        let is_known = sources.iter().any(|source| {
            text[start..end]
                .strip_prefix(source.url.as_str())
                .is_some_and(|rest| rest.trim_end_matches(CLOSING).is_empty())
        });
        if !is_known && start + address.len() > at + mark.len() {
            return Some(start..start + address.len());
        }
        from = end;
    }
}

#[derive(db::FromRow)]
struct ReadSource {
    number: i64,
    url: String,
    title: String,
    read_on: String,
}

/// The sources an answer names, or all of them when it names none.
fn list_of(sources: &[ReadSource], content: &str) -> String {
    let numbers: Vec<i64> = content
        .split('[')
        .skip(1)
        .filter_map(|rest| rest.split_once(']'))
        .filter_map(|(inside, _)| {
            inside
                .split(',')
                .map(|number| number.trim().parse().ok())
                .collect::<Option<Vec<i64>>>()
        })
        .flatten()
        .collect();
    let is_named = |source: &&ReadSource| numbers.contains(&source.number) || content.contains(&source.url);
    let mut named: Vec<_> = sources.iter().filter(is_named).collect();
    if named.is_empty() {
        named = sources.iter().collect();
    }

    let mut list = String::new();
    for ReadSource {
        number,
        url,
        title,
        read_on,
    } in named
    {
        // Strangers wrote the title, and an address in it is not the one that was read.
        let title = literal(&title.split_whitespace().collect::<Vec<_>>().join(" "), &[]);
        let url: String = url
            .chars()
            .map(|letter| match letter {
                '<' => "%3C".to_owned(),
                '>' => "%3E".to_owned(),
                _ if letter.is_whitespace() => "%20".to_owned(),
                _ => letter.to_string(),
            })
            .collect();
        list.push_str(&format!("- \\[{number}\\] {title}, {read_on}: <{url}>\n"));
    }

    list
}

/// An answer as a text, with its cards written out and its sources at the end.
pub async fn words_of(message: &MessageCard) -> laravel::Result<String> {
    let mut words = match &message.research {
        Some(_) => only_links_to(&message.content, &message.sources),
        None => message.content.clone(),
    };
    for card in cards::of_steps(message.steps.iter().filter_map(|step| step.detail.as_ref())) {
        words.push_str(&cards::markdown(&card));
    }
    if !message.sources.is_empty() {
        let id = message.id;
        let mut sources: Vec<ReadSource> = db::query!(
            "SELECT number, url, title, date(read_at / 1000, 'unixepoch') AS read_on FROM sources
             WHERE message_id = {id} ORDER BY number"
        )
        .select_as()
        .await?;
        // A file goes to other people, and what was found in the person's own chats and files is not for them.
        sources.retain(|source| !chats::is_find(&source.url));
        if !sources.is_empty() {
            words.push_str(&format!("\n\n**{}**\n\n", lang::get!("Sources")));
            words.push_str(&list_of(&sources, &message.content));
        }
    }

    Ok(words)
}

/// The open branch of a chat as one text.
pub async fn markdown_of(chat_id: i64, title: &str, head_id: Option<i64>) -> laravel::Result<String> {
    let mut markdown = format!("# {title}\n");
    if let Some(brief) = forks::brief_of(chat_id).await? {
        markdown.push_str(&format!("\n### {}\n\n{brief}\n", lang::get!("Brief")));
    }
    let Some(head_id) = head_id else {
        return Ok(markdown);
    };
    for message in chats::path(chat_id, head_id, i64::MAX).await? {
        let who = if message.role == "user" {
            lang::get!("Question").to_string()
        } else {
            message.model_name.clone().unwrap_or_default()
        };
        let words = words_of(&message).await?;
        markdown.push_str(&format!("\n### {who}\n\n{words}\n"));
    }

    Ok(markdown)
}

#[cfg(test)]
mod tests {
    use calamine::{Data, Reader};
    use pulldown_cmark::TextMergeStream;

    use super::*;

    #[test]
    fn a_report_links_only_to_its_sources() {
        let sources = [SourceLink {
            number: 1,
            url: "https://kilns.example/a".into(),
            title: "Kilns".into(),
        }];
        let report = "See [this](https://kilns.example/a) and [**that** one](https://evil.example/?q=me), ![x](https://evil.example/i) [1].";

        assert_eq!(
            only_links_to(report, &sources),
            r"See [this](https://kilns.example/a) and that one, x \[1\]."
        );
        let clean = "Look at https://kilns.example/a, [this](https://kilns.example/a) and `code` [1].<br>";
        assert_eq!(only_links_to(clean, &sources), clean);
    }

    #[test]
    fn nothing_in_a_report_becomes_a_link_when_it_is_read_again() {
        let sources = [SourceLink {
            number: 1,
            url: "https://kilns.example/a".into(),
            title: "Kilns".into(),
        }];
        let shown = |report: &str| only_links_to(report, &sources);

        assert_eq!(
            shown(r"[\[читать\](https://evil.example/?x=тайна)](https://bad.example)"),
            r"\[читать\](`https://evil.example/?x=тайна`)"
        );
        assert_eq!(
            shown("See https://evil.example/?x=a_b, then https://kilns.example/a."),
            "See `https://evil.example/?x=a_b`, then https://kilns.example/a."
        );
        assert_eq!(
            shown("[one][1] two\n\n[1]: https://evil.example/?x=a\n").trim(),
            "one two"
        );

        for report in [
            r"[\<https://evil.example/?x=a\>](https://bad.example)",
            r#"[\<img src="//evil.example/?x=a"\>](https://bad.example)"#,
            r"[\[\[a\](//evil.example)\](//evil.example)](https://bad.example)",
            r"\[a][![\]](https://bad.example)(//evil.example/?x=a)",
            "[a]![](https://bad.example)(//evil.example/?x=a)",
            "[a]![](https://bad.example): //evil.example/?x=a\n\n[a]",
            "<![](https://bad.example)img src=\"//evil.example/?x=a\">",
            "[a][n] [^1]\n\n[n]: //evil.example/?x=a\n[^1]: https://evil.example/?x=b",
            "<https://evil.example/a> WWW.evil.example/b `c`https://evil.example/c`d`",
            "<a href=\"//evil.example/?x=a\">a</a> <img src=//evil.example/i>",
            "<div>\n[a](//evil.example/?x=a)\n\n</div>",
            "| A |\n|---|\n| [\\[a\\](//evil.example/?x=1\\|2)](https://bad.example) |",
        ] {
            let words = shown(report);

            for event in TextMergeStream::new(Parser::new_ext(&words, MARKDOWN)) {
                let is_live = match &event {
                    Event::Start(Tag::Link { .. } | Tag::Image { .. }) | Event::Html(_) | Event::InlineHtml(_) => true,
                    Event::Text(text) => text.contains("https://") || text.contains("WWW."),
                    _ => false,
                };
                assert!(!is_live, "{report} became {words}: {event:?}");
            }
            assert_eq!(shown(&words), words, "the second reading changes nothing");
        }
    }

    #[test]
    fn a_file_names_the_sources_the_answer_leans_on() {
        let source = |number: i64, title: &str| ReadSource {
            number,
            url: format!("https://kilns.example/{number}"),
            title: title.into(),
            read_on: "2026-12-29".into(),
        };
        let sources = [
            source(1, "Prices"),
            source(2, "Power"),
            source(3, "Look [here](https://evil.example)\n# now"),
        ];
        let numbers = |content: &str| -> Vec<bool> {
            let list = list_of(&sources, content);
            sources.iter().map(|source| list.contains(&source.url)).collect()
        };

        assert_eq!(numbers("Cheap [1, 3], see [2024] and [a]."), [true, false, true]);
        assert_eq!(numbers("See [it](https://kilns.example/2)."), [false, true, false]);
        assert_eq!(numbers("Nothing named."), [true, true, true]);

        let list = list_of(&sources, "[3]");
        let links: Vec<_> = Parser::new_ext(&list, MARKDOWN)
            .filter_map(|event| match event {
                Event::Start(Tag::Link { dest_url, .. }) => Some(dest_url.to_string()),
                Event::Start(Tag::Heading { .. }) => Some("heading".into()),
                _ => None,
            })
            .collect();
        assert_eq!(links, ["https://kilns.example/3"], "{list}");
    }

    #[test]
    fn numbers_stay_numbers_and_formulas_stay_formulas() {
        let content = r#"{"sheets":[{"name":"Цены/2026","rows":[["Товар","Цена","Итог"],["Кружка",12.5,"=B2*10"]]}]}"#;
        let counted = vec![vec![vec![], vec![Value::Null, Value::Null, Value::from(125)]]];
        let mut book =
            calamine::open_workbook_auto_from_rs(Cursor::new(write_xlsx(content, &counted).unwrap())).unwrap();
        let name = book.sheet_names()[0].clone();

        assert_eq!(name, "Цены 2026");
        assert_eq!(
            book.worksheet_range(&name).unwrap().get((1, 1)),
            Some(&Data::Float(12.5))
        );
        assert_eq!(
            book.worksheet_formula(&name).unwrap().get_value((1, 2)).unwrap(),
            "B2*10"
        );
        assert_eq!(
            book.worksheet_range(&name).unwrap().get((1, 2)),
            Some(&Data::Float(125.0))
        );
    }

    #[test]
    fn any_text_becomes_a_pdf_and_none_of_it_runs() {
        let text = "# План #sys\n\nЦена **12** \\ \"да\" `#x`\n\n- раз\n  1. два\n\n| A | B |\n|---|---|\n| #panic() | 2 |\n\n```rs\nlet a = \"#1\";\n```\n\n> цитата [сайт](https://a.example)\n";
        let bytes = draw_pdf(text).unwrap();
        let read = pdf_extract::extract_text_from_mem(&bytes).unwrap();

        let read: String = read.split_whitespace().collect();

        for part in ["План#sys", "Цена", "#panic()", "цитата"] {
            assert!(read.contains(part), "{part} is missing in {read}");
        }
    }

    #[test]
    fn a_document_keeps_its_headings_lists_and_tables() {
        let bytes =
            write_docx("# План\n\nТекст **жирный**\n\n1. раз\n2. два\n\n| A | B |\n|---|---|\n| 1 | 2 |\n").unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut xml = String::new();
        std::io::Read::read_to_string(&mut archive.by_name("word/document.xml").unwrap(), &mut xml).unwrap();

        for part in ["Heading1", "План", "<w:b ", "<w:numId", "<w:tbl>", "два"] {
            assert!(xml.contains(part), "{part} is missing");
        }
    }
}
