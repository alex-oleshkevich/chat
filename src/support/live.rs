use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use laravel::container::singleton;
use serde::Serialize;
use tokio::sync::{oneshot, watch};
use tokio_util::sync::CancellationToken;

pub const TYPING: Duration = Duration::from_secs(4);

/// Wakes open chats when their journal grows and stops running answers. One server process only.
#[singleton]
#[derive(Default)]
pub struct Live {
    chats: Mutex<HashMap<i64, watch::Sender<()>>>,
    answers: Mutex<HashMap<i64, CancellationToken>>,
    /// Searches of researches that a person may end to get the report.
    searches: Mutex<HashMap<i64, CancellationToken>>,
    asks: Mutex<HashMap<(i64, String), Asked>>,
    company: Arc<Mutex<HashMap<i64, Vec<Visit>>>>,
    visits: AtomicU64,
}

struct Visit {
    id: u64,
    user_id: i64,
    /// The page as it calls itself.
    tab: Option<String>,
    /// The page is open, and the person looks at something else.
    away: bool,
    name: String,
    typed_at: Option<Instant>,
}

#[derive(Serialize)]
pub struct Person {
    id: i64,
    name: String,
    pub typing: bool,
}

/// A person looks at a chat while this value lives.
pub struct Presence {
    chat_id: i64,
    visit: u64,
    company: Arc<Mutex<HashMap<i64, Vec<Visit>>>>,
    wake: Option<watch::Sender<()>>,
}

impl Presence {
    pub fn company(&self) -> Vec<Person> {
        let company = self.company.lock().unwrap();
        let mut people: Vec<Person> = Vec::new();
        for visit in company.get(&self.chat_id).into_iter().flatten() {
            let typing = visit.typed_at.is_some_and(|at| at.elapsed() < TYPING);
            match people.iter_mut().find(|person| person.id == visit.user_id) {
                Some(person) => person.typing |= typing,
                None => people.push(Person {
                    id: visit.user_id,
                    name: visit.name.clone(),
                    typing,
                }),
            }
        }

        people
    }
}

impl Drop for Presence {
    fn drop(&mut self) {
        let mut company = self.company.lock().unwrap();
        if let Some(visits) = company.get_mut(&self.chat_id) {
            visits.retain(|visit| visit.id != self.visit);
            if visits.is_empty() {
                company.remove(&self.chat_id);
            }
        }
        drop(company);
        if let Some(wake) = &self.wake {
            wake.send_replace(());
        }
    }
}

struct Asked {
    user_id: i64,
    decision: oneshot::Sender<bool>,
}

impl Live {
    pub fn subscribe(&self, chat_id: i64) -> watch::Receiver<()> {
        let mut chats = self.chats.lock().unwrap();
        chats.retain(|_, sender| sender.receiver_count() > 0);

        chats.entry(chat_id).or_default().subscribe()
    }

    pub fn wake(&self, chat_id: i64) {
        if let Some(sender) = self.chats.lock().unwrap().get(&chat_id) {
            sender.send_replace(());
        }
    }

    pub fn started(&self, answer_id: i64) -> CancellationToken {
        self.answers.lock().unwrap().entry(answer_id).or_default().clone()
    }

    pub fn is_running(&self, answer_id: i64) -> bool {
        self.answers.lock().unwrap().contains_key(&answer_id)
    }

    pub fn finished(&self, answer_id: i64) {
        self.answers.lock().unwrap().remove(&answer_id);
        self.searched(answer_id);
    }

    pub fn searching(&self, answer_id: i64) -> CancellationToken {
        self.searches.lock().unwrap().entry(answer_id).or_default().clone()
    }

    /// The person has heard enough and wants the report. False when nothing is searched for this answer.
    pub fn write_up(&self, answer_id: i64) -> bool {
        let search = self.searches.lock().unwrap().remove(&answer_id);
        if let Some(search) = &search {
            search.cancel();
        }

        search.is_some()
    }

    pub fn searched(&self, answer_id: i64) {
        self.searches.lock().unwrap().remove(&answer_id);
    }

    pub fn stop(&self, answer_id: i64) {
        if let Some(token) = self.answers.lock().unwrap().get(&answer_id) {
            token.cancel();
        }
    }

    pub fn is_watched(&self, chat_id: i64) -> bool {
        self.chats
            .lock()
            .unwrap()
            .get(&chat_id)
            .is_some_and(|sender| sender.receiver_count() > 0)
    }

    pub fn ask(&self, answer_id: i64, call_id: &str, user_id: i64) -> oneshot::Receiver<bool> {
        let (decision, wait) = oneshot::channel();
        let mut asks = self.asks.lock().unwrap();
        asks.retain(|_, asked| !asked.decision.is_closed());
        asks.insert((answer_id, call_id.to_owned()), Asked { user_id, decision });

        wait
    }

    /// False when nobody waits for this person's decision here.
    pub fn decide(&self, answer_id: i64, call_id: &str, user_id: i64, allowed: bool) -> bool {
        let mut asks = self.asks.lock().unwrap();
        let key = (answer_id, call_id.to_owned());
        if asks.get(&key).is_none_or(|asked| asked.user_id != user_id) {
            return false;
        }

        asks.remove(&key)
            .is_some_and(|asked| asked.decision.send(allowed).is_ok())
    }

    pub fn enter(&self, chat_id: i64, user_id: i64, name: &str, tab: Option<String>) -> Presence {
        let id = self.visits.fetch_add(1, Ordering::Relaxed);
        self.company.lock().unwrap().entry(chat_id).or_default().push(Visit {
            id,
            user_id,
            tab,
            away: false,
            name: name.to_owned(),
            typed_at: None,
        });
        let wake = self.chats.lock().unwrap().get(&chat_id).cloned();
        if let Some(wake) = &wake {
            wake.send_replace(());
        }

        Presence {
            chat_id,
            visit: id,
            company: Arc::clone(&self.company),
            wake,
        }
    }

    /// The person has turned to this page or away from it.
    pub fn turn(&self, chat_id: i64, user_id: i64, tab: &str, away: bool) {
        for visit in self.company.lock().unwrap().get_mut(&chat_id).into_iter().flatten() {
            if visit.user_id == user_id && visit.tab.as_deref() == Some(tab) {
                visit.away = away;
            }
        }
    }

    /// True while the chat is on a screen of this person.
    pub fn is_seen(&self, chat_id: i64, user_id: i64) -> bool {
        self.company
            .lock()
            .unwrap()
            .get(&chat_id)
            .is_some_and(|visits| visits.iter().any(|visit| visit.user_id == user_id && !visit.away))
    }

    pub fn typing(&self, chat_id: i64, user_id: i64) {
        if let Some(visits) = self.company.lock().unwrap().get_mut(&chat_id) {
            for visit in visits.iter_mut().filter(|visit| visit.user_id == user_id) {
                visit.typed_at = Some(Instant::now());
            }
        }
        self.wake(chat_id);
    }
}
