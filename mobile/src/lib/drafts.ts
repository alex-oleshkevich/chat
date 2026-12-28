import { toast } from '@/components/toast';
import { GoneError, send } from '@/lib/api';
import { t } from '@/lib/i18n';
import { merge } from '@/lib/merge';

/**
 * Words that are typed and not sent, by place: the uid of a chat, or `new:` with the folder where a new chat begins.
 * The server gives them to the other devices of the person. A place that begins with `temporary:` never leaves this one.
 */
interface Draft {
    text: string;
    /** The version the server had last. */
    version: number;
    /** The words the server has, while they differ from ours. */
    base?: string;
}

interface Remote {
    content: string;
    version: number;
}

const SEND_AFTER = 1500;
const RETRY_AFTER = 30_000;

const known = new Map<string, Draft>();
const fields = new Map<string, (text: string) => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
const running = new Map<string, Promise<void>>();
/** Grows when the person leaves, so that an answer from before does not bring their words back. */
let people = 0;

const draftOf = (place: string): Draft => known.get(place) ?? { text: '', version: 0 };

function sendSoon(place: string, delay = SEND_AFTER) {
    if (!place.startsWith('temporary:')) {
        clearTimeout(timers.get(place));
        timers.set(
            place,
            setTimeout(() => void sync(place), delay),
        );
    }
}

function sync(place: string): Promise<void> {
    clearTimeout(timers.get(place));
    if (place.startsWith('temporary:')) {
        return Promise.resolve();
    }
    let work = running.get(place);
    if (!work) {
        work = exchange(place, people)
            .catch((error: unknown) => {
                if (!(error instanceof GoneError) && draftOf(place).base !== undefined) {
                    sendSoon(place, RETRY_AFTER);
                }
            })
            .finally(() => running.delete(place));
        running.set(place, work);
    }

    return work;
}

async function exchange(place: string, person: number) {
    const { text: sent, version, base } = draftOf(place);
    const path = `/drafts/${encodeURIComponent(place)}`;
    const remote =
        base === undefined
            ? await send<Remote>('GET', path)
            : await send<Remote>('PUT', path, { content: sent, version });
    if (person !== people) {
        return;
    }
    const mine = draftOf(place).text;
    if (remote.content === sent.trim()) {
        known.set(place, { text: mine, version: remote.version, base: mine === sent ? undefined : sent });
        if (mine !== sent) {
            sendSoon(place);
        }

        return;
    }

    const before = base ?? sent;
    const all = merge(before, mine, remote.content);
    const theirs = all === remote.content;
    known.set(place, { text: all, version: remote.version, base: theirs ? undefined : remote.content });
    fields.get(place)?.(all);
    if (!theirs) {
        sendSoon(place);
    }
    if (fields.has(place) && all !== mine && mine !== before) {
        toast(t('Added from another device.'));
    }
}

export const drafts = {
    get: (place: string) => draftOf(place).text,
    set: (place: string, words: string) => {
        const { text: before, version, base = before } = draftOf(place);
        const text = words.trim() === '' ? '' : words;
        if (text !== before) {
            known.set(place, { text, version, base: base === text ? undefined : base });
            sendSoon(place);
        }
    },
    /** Shows in the field what another device has written. */
    open: (place: string, show: (text: string) => void) => {
        fields.set(place, show);
        void sync(place);

        return () => {
            if (fields.get(place) === show) {
                fields.delete(place);
            }
        };
    },
    /** The chat has become temporary or stopped being so, and its words go to where they belong now. */
    move: (from: string, to: string) => {
        const words = draftOf(from).text;
        drafts.set(from, '');
        if (words !== '') {
            drafts.set(to, merge('', words, draftOf(to).text));
        }
    },
    /** The app goes to the background, where a timer may never fire, or comes back from it. */
    refresh: () => {
        for (const [place, { base }] of known) {
            if (base !== undefined || fields.has(place)) {
                void sync(place);
            }
        }
    },
    /** Gives the server what it does not have yet, before the person leaves. */
    save: () => Promise.all([...known].filter(([, { base }]) => base !== undefined).map(([place]) => sync(place))),
    clear: () => {
        people += 1;
        timers.forEach((timer) => clearTimeout(timer));
        timers.clear();
        running.clear();
        known.clear();
    },
};
