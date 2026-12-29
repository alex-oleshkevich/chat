import { router, usePage } from '@inertiajs/react';
import { useSyncExternalStore } from 'react';
import { toast } from 'sonner';

import { OverError, reason, RefusedError } from '@/lib/http';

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
        router.reload({ only: ['plan'] });
    } else {
        toast.error(reason(error));
        // The operator may have closed a model while the page was open.
        if (error instanceof RefusedError && error.status === 409) {
            router.reload({ only: ['models'] });
        }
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

/** Nothing while the plan lasts, in a chat with words of other people and when there is no free model. */
export function useFree() {
    const refused = useOver() !== undefined;
    const { plan, chat } = usePage<{ chat?: { others_wrote: boolean } }>().props;
    if (chat?.others_wrote || !plan?.free || plan.own_keys || !(plan.over || refused)) {
        return undefined;
    }

    return { ...plan.free, ready: plan.free.agreed && plan.free.left > 0 };
}
