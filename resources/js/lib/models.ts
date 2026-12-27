import { usePreference } from '@/lib/storage';
import type { Model } from '@/types';

/** The models of the short list: chosen by the service, added by the person in this browser, and the one in use. */
export function useShortList(models: Model[], current: number | null = null) {
    const [saved, save] = usePreference<string>('models', '');
    const added = new Set(saved.split(',').filter(Boolean).map(Number));

    return {
        short: models.filter((model) => model.featured || added.has(model.id) || model.id === current),
        isAdded: (model: Model) => !model.featured && added.has(model.id),
        add: (model: Model) => !model.featured && save([...added.add(model.id)].join()),
        drop: (model: Model) => save([...added].filter((id) => id !== model.id).join()),
    };
}
