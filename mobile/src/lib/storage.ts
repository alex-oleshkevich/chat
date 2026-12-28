import { File, Paths } from 'expo-file-system';
import { useCallback, useState, useSyncExternalStore } from 'react';

const WRITE_AFTER = 300;

let known: Record<string, unknown> | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

const place = () => new File(Paths.document, 'kept.json');

function all() {
    if (!known) {
        try {
            known = JSON.parse(place().textSync()) as Record<string, unknown>;
        } catch {
            known = {};
        }
    }

    return known;
}

function save() {
    listeners.forEach((listener) => listener());
    clearTimeout(timer);
    timer = setTimeout(write, WRITE_AFTER);
}

function write() {
    try {
        place().writeSync(JSON.stringify(known));
    } catch {
        // Without a place on the device the choice lives until the app is closed.
    }
}

function listen(listener: () => void) {
    listeners.add(listener);

    return () => {
        listeners.delete(listener);
    };
}

/** What one person has chosen and ticked must not wait for the next one. */
export function forgetKept() {
    known = {};
    listeners.forEach((listener) => listener());
    clearTimeout(timer);
    write();
}

/** A state that is still there after the app is opened again. */
export function useKept<T>(key: string, initial: T) {
    const [first] = useState(initial);
    const value = useSyncExternalStore(listen, () => (key in all() ? (all()[key] as T) : first));
    const set = useCallback(
        (next: T) => {
            all()[key] = next;
            save();
        },
        [key],
    );

    return [value, set] as const;
}
