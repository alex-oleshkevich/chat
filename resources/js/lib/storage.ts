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

export const drafts = {
    read: (key: string) => localStorage.getItem(`draft:${key}`) ?? '',
    write(key: string, text: string) {
        if (text.trim()) {
            localStorage.setItem(`draft:${key}`, text);
        } else {
            localStorage.removeItem(`draft:${key}`);
        }
    },
};

export function clearDrafts() {
    for (const key of Object.keys(localStorage)) {
        if (['draft:', 'queue:', 'card:'].some((kind) => key.startsWith(kind))) {
            localStorage.removeItem(key);
        }
    }
    void recordings.forgetAll();
}
