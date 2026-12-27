import { ChevronDownIcon } from 'lucide-react';
import { memo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { t } from '@/lib/i18n';
import type { Model } from '@/types';

const SEARCH_FROM = 8;

interface ModelPickerProps {
    models: Model[];
    value: number | null;
    onChange: (id: number) => void;
}

export const ModelPicker = memo(function ModelPicker({ models, value, onChange }: ModelPickerProps) {
    const [open, setOpen] = useState(false);
    const current = models.find((model) => model.id === value);

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={<Button variant="ghost" size="sm" className="min-w-0 shrink text-foreground @max-lg:px-1.5" />}
                aria-label={t('Model: :name', { name: current?.name ?? '' })}
            >
                <span className="truncate">{current?.name ?? t('Choose a model')}</span>
                <ChevronDownIcon className="text-muted-foreground" />
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 max-w-[calc(100vw-24px)] p-0">
                <Command defaultValue={String(value)}>
                    {models.length >= SEARCH_FROM && <CommandInput placeholder={t('Find a model')} />}
                    <CommandList className="max-h-96 p-1">
                        <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                        {models.map((model) => (
                            <CommandItem
                                key={model.id}
                                value={String(model.id)}
                                data-checked={model.id === value}
                                keywords={[model.name]}
                                onSelect={() => {
                                    onChange(model.id);
                                    setOpen(false);
                                }}
                            >
                                <span className="truncate">{model.name}</span>
                                {model.weight !== 'usual' && (
                                    <span className="shrink-0 grow text-end text-xs text-muted-foreground">
                                        {model.weight === 'light' ? t('lasts longer') : t('takes more')}
                                    </span>
                                )}
                            </CommandItem>
                        ))}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
});
