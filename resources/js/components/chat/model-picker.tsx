import { router } from '@inertiajs/react';
import { ChevronDownIcon, ChevronLeftIcon, ChevronRightIcon, XIcon } from 'lucide-react';
import { memo, useRef, useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { t } from '@/lib/i18n';
import { showModel } from '@/lib/models';
import type { Model } from '@/types';

const SEARCH_FROM = 8;

interface ModelPickerProps {
    models: Model[];
    value: number | null;
    onChange: (id: number) => void;
    /** Shows the way to the settings of models. */
    withSettings?: boolean;
}

export const ModelPicker = memo(function ModelPicker({ models, value, onChange, withSettings }: ModelPickerProps) {
    const [open, setOpen] = useState(false);
    const [all, setAll] = useState(false);
    const list = useRef<HTMLDivElement>(null);
    const short = models.filter((model) => model.shown || model.id === value);
    const current = models.find((model) => model.id === value);
    const more = short.length < models.length;
    const searchable = all || short.length >= SEARCH_FROM;

    function toggle(next: boolean) {
        setOpen(next);
        if (next) {
            setAll(false);
        }
    }

    function choose(model: Model) {
        if (all && !model.shown) {
            void showModel(model.id, true);
        }
        onChange(model.id);
        setOpen(false);
    }

    return (
        <Popover open={open} onOpenChange={toggle}>
            <PopoverTrigger
                render={<Button variant="ghost" size="sm" className="min-w-0 shrink text-foreground @max-lg:px-1.5" />}
                aria-label={t('Model: :name', { name: current?.name ?? '' })}
            >
                <span className="truncate">{current?.name ?? t('Choose a model')}</span>
                <ChevronDownIcon className="text-muted-foreground" />
            </PopoverTrigger>
            {/* Without a search field the first thing to focus would be the button that removes a model. */}
            <PopoverContent
                align="end"
                className="w-80 max-w-[calc(100vw-24px)] p-0"
                aria-label={t('Choose a model')}
                initialFocus={searchable ? true : list}
            >
                <Command ref={list} key={all ? 'all' : 'short'} defaultValue={String(value)}>
                    {all && (
                        <div className="flex items-center gap-1 px-1 pt-1 font-medium">
                            <IconButton label={t('Back')} onClick={() => setAll(false)}>
                                <ChevronLeftIcon />
                            </IconButton>
                            {t('All models')}
                        </div>
                    )}
                    {searchable && <CommandInput autoFocus={all} placeholder={t('Find a model')} />}
                    <CommandList className="max-h-96 p-1">
                        <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                        {(all ? models : short).map((model) => (
                            <CommandItem
                                key={model.id}
                                value={String(model.id)}
                                data-checked={model.id === value}
                                keywords={[model.name, model.maker]}
                                onSelect={() => choose(model)}
                            >
                                <span className="flex min-w-0 flex-col">
                                    <span className="truncate">{model.name}</span>
                                    <span className="text-xs text-pretty text-muted-foreground">
                                        {[all && model.maker, ...goodFor(model)].filter(Boolean).join(' · ')}
                                    </span>
                                </span>
                                <span className="shrink-0 grow self-start pt-0.5 text-end text-xs text-muted-foreground">
                                    {weightOf(model)}
                                </span>
                                {!all && !model.featured && model.shown && !model.main && (
                                    <IconButton
                                        label={t('Remove :name from the list', { name: model.name })}
                                        className="-my-1"
                                        onClick={(event) => {
                                            event.stopPropagation();
                                            void showModel(model.id, false);
                                        }}
                                    >
                                        <XIcon />
                                    </IconButton>
                                )}
                            </CommandItem>
                        ))}
                        {!all && more && (
                            <CommandItem value="all" keywords={[t('All models')]} onSelect={() => setAll(true)}>
                                <span className="grow">{t('All models')}</span>
                                <ChevronRightIcon className="text-muted-foreground" />
                            </CommandItem>
                        )}
                        {!all && withSettings && (
                            <CommandItem
                                value="settings"
                                keywords={[t('Set up models')]}
                                onSelect={() => router.visit('/settings/models')}
                            >
                                <span className="grow">{t('Set up models')}</span>
                                <ChevronRightIcon className="text-muted-foreground" />
                            </CommandItem>
                        )}
                    </CommandList>
                </Command>
            </PopoverContent>
        </Popover>
    );
});

/** What to choose the model for. The price tells how strong it is, the rest is known from its maker. */
function goodFor({ weight, uses_tools, sees_images }: Model) {
    return [
        weight >= 2 ? t('for hard tasks') : weight <= 0.5 ? t('for simple questions') : t('for everyday tasks'),
        !uses_tools && t('only talks, without the internet and files'),
        !sees_images && t('does not see pictures'),
    ];
}

/** How fast the model uses up the plan beside the first one of the list. */
function weightOf({ weight }: Model) {
    if (weight <= 0.5) {
        return t('lasts longer');
    }

    return weight >= 2 ? t('takes ×:times', { times: Math.round(weight) }) : null;
}
