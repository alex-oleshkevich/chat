import { useSyncExternalStore } from 'react';

function subscribe(notify: () => void) {
    document.addEventListener('visibilitychange', notify);

    return () => document.removeEventListener('visibilitychange', notify);
}

export function useVisible() {
    return useSyncExternalStore(subscribe, () => !document.hidden);
}
