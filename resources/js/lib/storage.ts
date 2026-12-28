import { useSyncExternalStore } from 'react';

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
