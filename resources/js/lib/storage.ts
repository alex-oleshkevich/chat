import { useSyncExternalStore } from 'react';

import { recordings } from '@/lib/kept-recording';

export type Theme = 'system' | 'light' | 'dark';

function subscribe(notify: () => void) {
    addEventListener('storage', notify);
    addEventListener('preference', notify);

    return () => {
        removeEventListener('storage', notify);
        removeEventListener('preference', notify);
    };
}

export function usePreference<T extends string>(key: string, fallback: T) {
    const value = useSyncExternalStore(subscribe, () => (localStorage.getItem(key) as T | null) ?? fallback);

    function set(next: T) {
        localStorage.setItem(key, next);
        dispatchEvent(new Event('preference'));
        if (key === 'theme') {
            dispatchEvent(new Event('themechange'));
        }
    }

    return [value, set] as const;
}

/** The draft of a temporary chat goes away with its tab, as the chat itself goes without a word. */
const shelf = (key: string) => (key.startsWith('temporary:') ? sessionStorage : localStorage);

export const drafts = {
    read: (key: string) => shelf(key).getItem(`draft:${key}`) ?? '',
    write(key: string, text: string) {
        if (text.trim()) {
            shelf(key).setItem(`draft:${key}`, text);
        } else {
            shelf(key).removeItem(`draft:${key}`);
        }
    },
};

/** What was typed in a temporary chat and not sent. */
export function forgetTexts(uid: string) {
    drafts.write(`temporary:${uid}`, '');
    localStorage.removeItem(`queue:${uid}`);
}

export function clearDrafts() {
    for (const store of [localStorage, sessionStorage]) {
        for (const key of Object.keys(store)) {
            if (['draft:', 'queue:', 'card:'].some((kind) => key.startsWith(kind))) {
                store.removeItem(key);
            }
        }
    }
    void recordings.forgetAll();
}
