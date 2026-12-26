import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';

import { OverError, reason } from '@/lib/http';

let over: string | undefined;
const listeners = new Set<() => void>();

function set(next: string | undefined) {
    over = next;
    listeners.forEach((listener) => listener());
}

/** A plan that is used up is shown as a card with a way out, everything else as a short notice. */
export function report(error: unknown) {
    if (error instanceof OverError) {
        set(error.message);
    } else {
        toast.error(reason(error));
    }
}

export const forgetOver = () => over !== undefined && set(undefined);

export function useOver() {
    return useSyncExternalStore(
        (listener) => {
            listeners.add(listener);

            return () => listeners.delete(listener);
        },
        () => over,
    );
}
