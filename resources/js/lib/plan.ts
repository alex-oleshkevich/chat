import { router, usePage } from '@inertiajs/react';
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
        router.reload({ only: ['plan'] });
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

/** Nothing while the plan lasts, in a chat with other people and when there is no free model. */
export function useFree(room = false) {
    const refused = useOver() !== undefined;
    const { plan } = usePage().props;
    if (room || !plan?.free || plan.own_keys || !(plan.over || refused)) {
        return undefined;
    }

    return { ...plan.free, ready: plan.free.agreed && plan.free.left > 0 };
}
