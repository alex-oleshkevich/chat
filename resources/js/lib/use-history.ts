import { useEffect, useEffectEvent, useState } from 'react';

const ONE_STEP_MS = 700;
const MOST_STEPS = 100;

interface Kept<T> {
    past: T[];
    now: T;
    future: T[];
    kind?: string;
    at: number;
}

/** Steps back and forward. Quick changes of one kind, as when a slider is dragged, are one step. */
export function useHistory<T>(initial: () => T, locked = false) {
    const [kept, setKept] = useState<Kept<T>>(() => ({ past: [], now: initial(), future: [], at: 0 }));

    const undo = () =>
        setKept(({ past, now, future }) =>
            past.length === 0
                ? { past, now, future, at: 0 }
                : { past: past.slice(0, -1), now: past.at(-1)!, future: [now, ...future], at: 0 },
        );
    const redo = () =>
        setKept(({ past, now, future }) =>
            future.length === 0
                ? { past, now, future, at: 0 }
                : { past: [...past, now], now: future[0], future: future.slice(1), at: 0 },
        );

    const press = useEffectEvent((event: KeyboardEvent) => {
        const writes =
            event.target instanceof HTMLElement &&
            event.target.matches('textarea, input:not([type=range]), [contenteditable]');
        if (event.code === 'KeyZ' && (event.ctrlKey || event.metaKey) && !writes && !locked) {
            event.preventDefault();
            (event.shiftKey ? redo : undo)();
        }
    });
    useEffect(() => {
        const listener = (event: KeyboardEvent) => press(event);
        addEventListener('keydown', listener);

        return () => removeEventListener('keydown', listener);
    }, []);

    return {
        now: kept.now,
        canUndo: kept.past.length > 0 && !locked,
        canRedo: kept.future.length > 0 && !locked,
        undo,
        redo,
        change: (make: (now: T) => T, kind?: string) =>
            setKept((known) => {
                const at = Date.now();
                const goesOn = kind !== undefined && kind === known.kind && at - known.at < ONE_STEP_MS;

                return {
                    past: goesOn ? known.past : [...known.past, known.now].slice(-MOST_STEPS),
                    now: make(known.now),
                    future: [],
                    kind,
                    at,
                };
            }),
        /** What becomes known by itself is not a step, and it is as true for the steps already made. */
        correct: (make: (now: T) => T) =>
            setKept((known) => ({
                ...known,
                past: known.past.map(make),
                now: make(known.now),
                future: known.future.map(make),
            })),
    };
}
