import { toast } from 'sonner';

import { RefusedError, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import { recordings } from '@/lib/kept-recording';

/**
 * Words that are typed and not sent yet. They live in this browser first, so typing never waits for anything, and a
 * moment after the last letter they go to the server, where the other devices of the person find them.
 *
 * `draft:<place>` is the text and `drafted:<place>` is what we know about it. A place is the uid of a chat, or `new:`
 * with the folder where a new chat begins. A place that begins with `temporary:` leaves no trace: its words stay in this
 * tab and never reach the server.
 */
interface Known {
    /** The version the server had last. */
    version: number;
    /** The words the server has, while they differ from ours. */
    base?: string;
    /** The server will never take this draft, as its chat is gone. */
    refused?: boolean;
}

interface Remote {
    content: string;
    version: number;
}

const KEEP_AFTER = 300;
const SEND_AFTER = 1500;
const SEND_AT_LEAST = 10_000;
const RETRY_AFTER = 30_000;
/** What a browser agrees to send from a page that is going away. */
const MOST_AT_THE_END = 60_000;

const opened = new Map<string, OpenDraft>();
const waiting = new Map<string, { timer: number; since: number }>();
const running = new Map<string, Promise<void>>();
let owner: string | undefined;
let closed = false;

const isTemporary = (key: string) => key.startsWith('temporary:');
const shelf = (key: string) => (isTemporary(key) ? sessionStorage : localStorage);

export function readDraft(key: string) {
    return shelf(key).getItem(`draft:${key}`) ?? '';
}

function known(key: string): Known {
    if (isTemporary(key)) {
        return { version: 0 };
    }
    const saved = localStorage.getItem(`drafted:${key}`);
    if (saved) {
        return JSON.parse(saved) as Known;
    }

    // Words from before the drafts had a place on the server.
    return readDraft(key) ? { version: 0, base: '' } : { version: 0 };
}

function keep(key: string, text: string, about: Known) {
    try {
        if (text) {
            shelf(key).setItem(`draft:${key}`, text);
        } else {
            shelf(key).removeItem(`draft:${key}`);
        }
        if (isTemporary(key)) {
            return;
        }
        if (text || about.base !== undefined) {
            localStorage.setItem(`drafted:${key}`, JSON.stringify(about));
        } else {
            localStorage.removeItem(`drafted:${key}`);
        }
    } catch {
        // The storage is full or closed. The words stay in the field.
    }
}

function write(key: string, words: string) {
    const [text, before, about] = [words.trim() ? words : '', readDraft(key), known(key)];
    if (closed || text === before) {
        return;
    }
    const base = about.base ?? before;
    keep(key, text, { version: about.version, base: base === text ? undefined : base });
    sendSoon(key);
}

/** Puts two texts together so that nothing typed is lost. */
export function merge(base: string, mine: string, theirs: string) {
    if (mine === base || theirs.startsWith(mine) || theirs.endsWith(mine)) {
        return theirs;
    }
    if (theirs === base || mine.startsWith(theirs) || mine.endsWith(theirs)) {
        return mine;
    }
    if (base && theirs.includes(base)) {
        return theirs.replace(base, () => mine);
    }

    return `${theirs}\n\n${mine}`;
}

function sendSoon(key: string, delay = SEND_AFTER) {
    if (isTemporary(key)) {
        return;
    }
    const last = waiting.get(key);
    const since = last?.since ?? Date.now();
    clearTimeout(last?.timer);
    const left = Math.max(0, since + SEND_AT_LEAST - Date.now());
    const timer = window.setTimeout(() => void sync(key), delay === SEND_AFTER ? Math.min(delay, left) : delay);
    waiting.set(key, { timer, since });
}

async function sync(key: string, atTheEnd = false): Promise<void> {
    if (isTemporary(key)) {
        return;
    }
    clearTimeout(waiting.get(key)?.timer);
    waiting.delete(key);
    const before = running.get(key);
    if (before && !atTheEnd) {
        return before;
    }
    const work = exchange(key, atTheEnd)
        .catch((error: unknown) => {
            if (error instanceof RefusedError && [403, 404, 422].includes(error.status)) {
                refuse(key);
            } else if (known(key).base !== undefined) {
                sendSoon(key, RETRY_AFTER);
            }
        })
        .finally(() => running.get(key) === work && running.delete(key));
    running.set(key, work);

    return work;
}

async function exchange(key: string, atTheEnd: boolean) {
    opened.get(key)?.save();
    // The server drops the spaces around any text, so they make no difference between two devices either.
    const sent = readDraft(key);
    const { base, version } = known(key);
    const url = `/drafts/${encodeURIComponent(key)}`;
    const remote =
        base === undefined
            ? await send<Remote>('GET', url)
            : await send<Remote>(
                  'PUT',
                  url,
                  { content: sent, version },
                  undefined,
                  atTheEnd && sent.length < MOST_AT_THE_END,
              );
    if (closed) {
        return;
    }

    const field = opened.get(key);
    field?.save();
    const mine = readDraft(key);
    if (remote.content === sent.trim()) {
        keep(key, mine, { version: remote.version, base: mine === sent ? undefined : sent });
        if (mine !== sent) {
            sendSoon(key);
        }

        return;
    }
    // Changing the field would break the word that is being composed in it.
    if (field?.composing) {
        sendSoon(key);

        return;
    }

    const all = merge(base ?? sent, mine, remote.content);
    const isTheirs = all === remote.content;
    keep(key, all, { version: remote.version, base: isTheirs ? undefined : remote.content });
    field?.show(all);
    if (!isTheirs) {
        sendSoon(key);
    }
    if (field && all !== mine && mine !== (base ?? sent)) {
        toast(t('Added from another device.'));
    }
}

/** A folder that is gone gives its draft to the general one. For a chat that is gone the words stay here. */
function refuse(key: string) {
    const [text, { base, version }] = [readDraft(key), known(key)];
    if (key.startsWith('new:') && key !== 'new:0' && !opened.has(key)) {
        keep(key, '', { version: 0 });
        if (text && base !== undefined) {
            addToDraft('new:0', text);
        }
    } else if (base !== undefined) {
        keep(key, text, { version, base, refused: true });
    }
}

/** Adds words to a draft without touching what is already there. */
export function addToDraft(key: string, words: string) {
    const field = opened.get(key);
    field?.save();
    const before = readDraft(key);
    write(key, merge('', words, before));
    field?.show(readDraft(key));
}

export function forgetWords(key: string) {
    write(key, '');
}

/** The chat has become temporary or stopped being so, and the words go to where they belong now. */
export function moveDraft(from: string, to: string) {
    const words = readDraft(from);
    write(from, '');
    if (words) {
        addToDraft(to, words);
    }
}

/** The draft of one place while its field is on the page. */
export class OpenDraft {
    composing = false;
    private edited = false;
    private timer = 0;
    /** What the field and the storage agreed on last. Another tab may have changed the storage since. */
    private seen: string;
    /** The words on their way to the chat. They stay in the draft until the chat has them. */
    private leaving = '';

    constructor(
        private key: string,
        private field: HTMLTextAreaElement,
        private onShow: () => void,
    ) {
        this.seen = readDraft(key);
        // A new value puts the cursor after it, and the person goes on where the words end.
        const { value } = field;
        field.value = '';
        field.value = value;
        field.addEventListener('compositionstart', this.compose);
        field.addEventListener('compositionend', this.compose);
        addEventListener('storage', this.follow);
        opened.set(key, this);
        void sync(key);
    }

    private compose = ({ type }: Event) => {
        this.composing = type === 'compositionstart';
    };

    private follow = ({ key }: StorageEvent) => {
        if (key === `draft:${this.key}` && !this.edited && !this.composing && !this.leaving) {
            this.show(readDraft(this.key));
        }
    };

    /** Called on every letter, so it must stay this small. */
    note() {
        this.edited = true;
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => this.save(), KEEP_AFTER);
    }

    save() {
        if (!this.edited) {
            return;
        }
        this.edited = false;
        clearTimeout(this.timer);
        const [text, stored] = [
            [this.leaving, this.field.value].filter((words) => words.trim()).join('\n\n'),
            readDraft(this.key),
        ];
        const all = stored === this.seen ? text : merge(this.seen, text, stored);
        write(this.key, all);
        this.seen = readDraft(this.key);
        if (all !== text && !this.leaving) {
            this.show(all);
        }
    }

    show(text: string) {
        const { field } = this;
        this.seen = text;
        if (field.value === text) {
            return;
        }
        const { value, selectionStart, selectionEnd } = field;
        const shift = text.endsWith(value) && !text.startsWith(value) ? text.length - value.length : 0;
        field.value = text;
        if (document.activeElement === field) {
            const isAtTheEnd = selectionStart === value.length;
            field.setSelectionRange(
                isAtTheEnd ? text.length : selectionStart + shift,
                isAtTheEnd ? text.length : selectionEnd + shift,
            );
        }
        this.onShow();
    }

    /** The field is empty already, and the draft follows when the chat has taken the words. */
    async leave(words: string, sending: unknown) {
        this.leaving = words;
        this.note();
        const taken = await sending;
        this.leaving = '';
        // The words that were refused have no field to come back to.
        if (taken === false && !this.field.isConnected) {
            return;
        }
        this.edited = true;
        this.save();
        const next = opened.get(this.key);
        if (next && next !== this && !next.edited) {
            next.show(readDraft(this.key));
        }
    }

    close() {
        this.save();
        this.field.removeEventListener('compositionstart', this.compose);
        this.field.removeEventListener('compositionend', this.compose);
        removeEventListener('storage', this.follow);
        opened.delete(this.key);
    }
}

function unsaved() {
    opened.forEach((draft) => draft.save());

    return Object.keys(localStorage)
        .filter((name) => name.startsWith('draft:') || name.startsWith('drafted:'))
        .map((name) => name.slice(name.indexOf(':') + 1))
        .filter((key, index, keys) => keys.indexOf(key) === index)
        .filter((key) => {
            const { base, refused } = known(key);

            return base !== undefined && !refused;
        });
}

/** The words in this browser belong to one person. Whoever signs in next must not see them. */
export function claimDrafts(user: number | undefined) {
    if (user === undefined || (owner === String(user) && !closed)) {
        return;
    }
    owner = String(user);
    closed = false;
    const last = localStorage.getItem('drafts-of');
    if (last !== null && last !== owner) {
        forget();
    }
    localStorage.setItem('drafts-of', owner);
}

function forget() {
    void recordings.forgetAll();
    waiting.forEach(({ timer }) => clearTimeout(timer));
    waiting.clear();
    for (const store of [localStorage, sessionStorage]) {
        for (const name of Object.keys(store)) {
            if (['draft:', 'drafted:', 'queue:', 'card:', 'drafts-of'].some((kind) => name.startsWith(kind))) {
                store.removeItem(name);
            }
        }
    }
}

/** Gives the server everything it does not have yet, before the person signs out. */
export async function saveDrafts() {
    await Promise.all(unsaved().map((key) => sync(key, true)));
}

/** The person has signed out. The page that goes away must not write its words again. */
export function closeDrafts() {
    closed = true;
    forget();
}

/** Keeps the drafts of this browser and of the server the same while the app is open. */
export function watchDrafts() {
    const sendAll = () => unsaved().forEach((key) => void sync(key));
    const refresh = () => {
        sendAll();
        opened.forEach((_, key) => void sync(key));
    };
    const turn = () => {
        if (document.hidden) {
            unsaved().forEach((key) => void sync(key, true));
        } else {
            refresh();
        }
    };
    const end = () => opened.forEach((draft) => draft.save());

    sendAll();
    addEventListener('online', refresh);
    addEventListener('focus', refresh);
    addEventListener('pagehide', end);
    document.addEventListener('visibilitychange', turn);

    return () => {
        removeEventListener('online', refresh);
        removeEventListener('focus', refresh);
        removeEventListener('pagehide', end);
        document.removeEventListener('visibilitychange', turn);
    };
}
