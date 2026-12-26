use std::collections::HashMap;
use std::sync::Mutex;

use laravel::container::singleton;
use tokio::sync::watch;
use tokio_util::sync::CancellationToken;

/// Wakes open chats when their journal grows and stops running answers. One server process only.
#[singleton]
#[derive(Default)]
pub struct Live {
    chats: Mutex<HashMap<i64, watch::Sender<()>>>,
    answers: Mutex<HashMap<i64, CancellationToken>>,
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
    }

    pub fn stop(&self, answer_id: i64) {
        if let Some(token) = self.answers.lock().unwrap().get(&answer_id) {
            token.cancel();
        }
    }
}
