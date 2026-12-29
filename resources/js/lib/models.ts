import { router } from '@inertiajs/react';
import { toast } from 'sonner';

import { reason, send } from '@/lib/http';
import type { Model } from '@/types';

async function save(url: string, body: unknown, props: string[]) {
    try {
        await send('PUT', url, body);
        router.reload({ only: props });
    } catch (error) {
        toast.error(reason(error));
    }
}

/** Puts a model into the short list of this person or takes it out. */
export const showModel = (id: number, shown: boolean) => save(`/settings/picker/${id}`, { shown }, ['models']);

/** Without a model the choice is left to the service. */
export const chooseModel = (role: string, model_id: number | null) =>
    save(`/settings/models/${role}`, { model_id }, ['models', 'choices']);

/** The short list of the person, or what we recommend when nothing else is left in it. */
export function offered(models: Model[], except?: string | null) {
    const others = models.filter((model) => model.name !== except);
    const short = others.filter((model) => model.shown);

    return short.length > 0 ? short : others.filter((model) => model.featured);
}
