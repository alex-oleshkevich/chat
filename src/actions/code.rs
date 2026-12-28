use std::io::{Cursor, Read, Write};

use laravel::lang;
use zip::write::{SimpleFileOptions, ZipWriter};

use crate::actions::computers;
use crate::actions::files::{self, StoredFile};

const RUN: &str = include_str!("code/run.sh");
const PACK: &str = include_str!("code/pack.py");
/// Reads the length of `RUN`, `RUN` itself and then the box with the program.
pub const UNPACK: &str = r#"here=$(mktemp -d) && read -r size && head -c "$size" > "$here/run.sh" && cat > "$here/box.zip" && exec bash "$here/run.sh" "$here" 2>/dev/null"#;

const MOST_BYTES: usize = 20 * 1024 * 1024;
const MOST_FILES: usize = 10;
const MOST_PRINTED: usize = 32_000;

/// What a program left behind.
#[derive(Debug, Default)]
pub struct Made {
    pub printed: String,
    /// Zero when the program ended well.
    pub exit: i32,
    pub files: Vec<(String, Vec<u8>)>,
    /// The names under which the program found the files it was given.
    pub read: Vec<String>,
    /// There were more files than can be taken.
    pub left_out: bool,
}

/// Runs a program beside these files on the computer of the person, without the network and without their other files.
pub async fn run(user_id: i64, program: &str, files: &[StoredFile]) -> laravel::Result<Made> {
    if files.iter().map(|file| file.bytes).sum::<i64>() > MOST_BYTES as i64 {
        laravel::abort!(
            422,
            "{}",
            lang::get!("The files are too large to work with, 20 MB is the most.")
        );
    }

    let mut inputs: Vec<(String, Vec<u8>)> = Vec::new();
    for file in files {
        let mut name = plain(&file.name);
        if inputs.iter().any(|(taken, _)| *taken == name) {
            name = format!("{} {name}", inputs.len() + 1);
        }
        inputs.push((name, files::bytes(file).await?));
    }
    let made = unpack(&computers::run_code(user_id, parcel(program, &inputs)?).await?)?;

    Ok(Made {
        read: inputs.into_iter().map(|(name, _)| name).collect(),
        ..made
    })
}

fn parcel(program: &str, files: &[(String, Vec<u8>)]) -> laravel::Result<Vec<u8>> {
    let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
    let mut put = |name: &str, bytes: &[u8]| -> laravel::Result<()> {
        archive.start_file(name, SimpleFileOptions::default())?;
        archive.write_all(bytes)?;

        Ok(())
    };
    put("main.py", program.as_bytes())?;
    put("pack.py", PACK.as_bytes())?;
    for (name, bytes) in files {
        put(&format!("files/{name}"), bytes)?;
    }
    let archive = archive.finish()?.into_inner();

    Ok([format!("{}\n", RUN.len()).as_bytes(), RUN.as_bytes(), &archive].concat())
}

/// The archive comes from a computer where a stranger's words may have run, so neither its names nor its sizes are trusted.
fn unpack(bytes: &[u8]) -> laravel::Result<Made> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes))?;
    let mut made = Made::default();
    let mut left = MOST_BYTES;

    for index in 0..archive.len() {
        let part = archive.by_index(index)?;
        let name = part.name()?.into_owned();
        let mut bytes = Vec::new();
        part.take(left as u64 + 1).read_to_end(&mut bytes)?;
        let Some(rest) = left.checked_sub(bytes.len()) else {
            made.left_out = true;
            break;
        };
        left = rest;
        match name.as_str() {
            "exit" => made.exit = String::from_utf8_lossy(&bytes).trim().parse().unwrap_or(1),
            "said" => {
                made.printed = String::from_utf8_lossy(&bytes[..bytes.len().min(MOST_PRINTED)]).into_owned();
                if bytes.len() > MOST_PRINTED {
                    made.printed.push_str("\n[The rest is cut. Print less.]");
                }
            }
            "left_out" => made.left_out = true,
            _ if made.files.len() == MOST_FILES => made.left_out = true,
            _ => made.files.push((plain(&name), bytes)),
        }
    }

    Ok(made)
}

/// A name without folders and signs that mean something to a system.
pub fn plain(name: &str) -> String {
    let last = name.rsplit(['/', '\\']).next().unwrap_or_default();
    let name: String = last
        .chars()
        .map(|sign| if sign.is_control() { ' ' } else { sign })
        .take(120)
        .collect();

    match name.trim().trim_start_matches('.') {
        "" => "file".to_owned(),
        name => name.to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_parcel_begins_with_its_script() {
        let parcel = parcel("print(1)", &[("prices.csv".to_owned(), b"a,b".to_vec())]).unwrap();
        let end = parcel.iter().position(|byte| *byte == b'\n').unwrap();
        let size: usize = std::str::from_utf8(&parcel[..end]).unwrap().parse().unwrap();
        let (script, archive) = parcel[end + 1..].split_at(size);

        assert_eq!(script, RUN.as_bytes());
        let mut archive = zip::ZipArchive::new(Cursor::new(archive)).unwrap();
        assert!(archive.by_name("main.py").is_ok());
        assert!(archive.by_name("files/prices.csv").is_ok());
    }

    fn left_behind(parts: &[(String, Vec<u8>)]) -> Vec<u8> {
        let mut archive = ZipWriter::new(Cursor::new(Vec::new()));
        for (name, bytes) in parts {
            archive.start_file(name, SimpleFileOptions::default()).unwrap();
            archive.write_all(bytes).unwrap();
        }

        archive.finish().unwrap().into_inner()
    }

    #[test]
    fn a_program_cannot_give_too_much() {
        let many: Vec<_> = (0..=MOST_FILES)
            .map(|number| (format!("out/{number}"), Vec::new()))
            .collect();
        let made = unpack(&left_behind(&many)).unwrap();
        assert_eq!((made.files.len(), made.left_out), (MOST_FILES, true));

        let made = unpack(&left_behind(&[
            ("exit".to_owned(), b"1".to_vec()),
            ("said".to_owned(), vec![b'a'; MOST_PRINTED + 1]),
            ("out/huge".to_owned(), vec![0; MOST_BYTES]),
        ]))
        .unwrap();
        assert_eq!((made.exit, made.files.len(), made.left_out), (1, 0, true));
        assert!(made.printed.ends_with("a\n[The rest is cut. Print less.]"));
    }

    #[test]
    fn names_from_a_program_lead_nowhere() {
        assert_eq!(plain("out/../../etc/passwd"), "passwd");
        assert_eq!(plain("out/.."), "file");
        assert_eq!(plain("out/отчёт 1.xlsx"), "отчёт 1.xlsx");
    }
}
