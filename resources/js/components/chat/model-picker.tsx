import { ChevronDownIcon } from 'lucide-react';
import { memo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { money, t } from '@/lib/i18n';
import { estimate } from '@/lib/price';
import type { Model } from '@/types';

const SEARCH_FROM = 8;

interface ModelPickerProps {
    models: Model[];
    value: number | null;
    tokens: number;
    onChange: (id: number) => void;
}

export const ModelPicker = memo(function ModelPicker({ models, value, tokens, onChange }: ModelPickerProps) {
    const [open, setOpen] = useState(false);
    const current = models.find((model) => model.id === value);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={<Button variant="ghost" size="sm" className="min-w-0 shrink text-foreground" />}
                aria-label={t('Model: :name', { name: current?.name ?? '' })}
            >
                <span className="truncate">{current?.name ?? t('Choose a model')}</span>
                <ChevronDownIcon className="text-muted-foreground" />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-24px)] p-0">
                <Command defaultValue={String(value)}>
                    {models.length >= SEARCH_FROM && <CommandInput placeholder={t('Find a model')} />}
                    <CommandList className="max-h-96 p-1">
                        <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                        {models.map((model) => (
                            <CommandItem
                                key={model.id}
                                value={String(model.id)}
                                data-checked={model.id === value}
                                keywords={[model.name, model.provider_name]}
                                onSelect={() => {
                                    onChange(model.id);
                                    setOpen(false);
                                }}
                            >
                                <ModelRow model={model} tokens={tokens} />
                            </CommandItem>
                        ))}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
});

export function ModelRow({ model, tokens }: { model: Model; tokens: number }) {
    return (
        <span className="flex w-full min-w-0 items-center gap-3 py-0.5">
            <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{model.name}</span>
                <span className="truncate text-xs text-muted-foreground">{model.provider_name}</span>
            </span>
            <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                ≈ {money(estimate(model, tokens))}
            </span>
        </span>
    );
}
