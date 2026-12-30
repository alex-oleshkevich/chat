import { ChevronDownIcon } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { exact, t } from '@/lib/i18n';
import type { Purpose, ServiceModel as Model } from '@/types';
import { cn } from 'cn';

export type Job = 'fast' | 'free' | 'search' | 'research' | 'image_edit' | Purpose;

/** The same ordinary answer as in `src/models/ai_model.rs`. */
const TYPICAL_QUESTION = 9000;
const TYPICAL_ANSWER = 800;
/** The search is billed apart from the model that runs it. */
const SEARCH_NANO = 7_500_000;

export function costOf(model: Model, role: Job): number | null {
    if (role === 'search') {
        return SEARCH_NANO;
    }
    if (model.purpose === 'chat') {
        return (TYPICAL_QUESTION * model.input_pico + TYPICAL_ANSWER * model.output_pico) / 1000;
    }

    return model.purpose === 'embedding' ? model.input_pico * 1000 : model.unit_nano;
}

export function priceOf(model: Model, role: Job = model.purpose) {
    const cost = costOf(model, role);
    if (cost === null) {
        return t('unknown');
    }
    const price = exact(cost);
    switch (role) {
        case 'search':
            return t(':price a search', { price });
        case 'embedding':
            return t(':price per million', { price });
        case 'image':
        case 'image_edit':
        case 'music':
            return t(':price each', { price });
        case 'video':
            return t(':price a second', { price });
        case 'transcription':
            return t(':price a minute', { price });
        case 'speech':
            return t(':price per 1000 letters', { price });
        default:
            return t(':price an answer', { price });
    }
}

interface ModelSelectProps {
    label: string;
    role: Job;
    models: Model[];
    value: number | null;
    onChange: (id: number | null) => void;
    /** The work can stay without a model. */
    optional?: boolean;
    className?: string;
}

export function ModelSelect({ label, role, models, value, onChange, optional, className }: ModelSelectProps) {
    const [open, setOpen] = useState(false);
    const current = models.find((model) => model.id === value);

    function choose(id: number | null) {
        setOpen(false);
        if (id !== value) {
            onChange(id);
        }
    }

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={
                    <Button type="button" variant="outline" size="sm" className={cn('justify-between', className)} />
                }
                aria-label={`${label}: ${current?.name ?? t('not chosen')}`}
                disabled={models.length === 0}
            >
                <span className={cn('truncate font-normal', !current && 'text-muted-foreground')}>
                    {current?.name ?? (models.length === 0 ? t('none is open') : t('not chosen'))}
                </span>
                <ChevronDownIcon className="text-muted-foreground" />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-84 max-w-[calc(100vw-24px)] p-0" aria-label={label}>
                <Command defaultValue={String(value)}>
                    <CommandInput placeholder={t('Find a model')} />
                    <CommandList className="max-h-96 p-1">
                        <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                        {optional && value !== null && (
                            <CommandItem value="none" keywords={[t('not chosen')]} onSelect={() => choose(null)}>
                                {t('not chosen')}
                            </CommandItem>
                        )}
                        {models.map((model) => (
                            <CommandItem
                                key={model.id}
                                value={String(model.id)}
                                data-checked={model.id === value}
                                keywords={[model.name, model.slug, model.provider_name]}
                                onSelect={() => choose(model.id)}
                            >
                                <span className="flex min-w-0 flex-col">
                                    <span className="truncate">{model.name}</span>
                                    <span className="truncate text-xs text-muted-foreground">{model.slug}</span>
                                </span>
                                <span className="shrink-0 grow self-start pt-0.5 text-end text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                    {priceOf(model, role)}
                                </span>
                            </CommandItem>
                        ))}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
}
