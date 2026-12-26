import { useSyncExternalStore } from 'react';

const query = matchMedia('(min-width: 1100px)');

function subscribe(notify: () => void) {
    query.addEventListener('change', notify);

    return () => query.removeEventListener('change', notify);
}

export function useWide() {
    return useSyncExternalStore(subscribe, () => query.matches);
}
