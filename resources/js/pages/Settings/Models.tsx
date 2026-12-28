import { Head } from '@inertiajs/react';
import { ChevronDownIcon, LoaderCircleIcon, StarIcon, Volume2Icon } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { SectionHead, Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import { chooseModel, showModel } from '@/lib/models';
import { playSample } from '@/lib/player';
import type { Model } from '@/types';
import { cn } from 'cn';

type Role = 'research' | 'image' | 'image_edit' | 'video' | 'music' | 'speech';

interface Offer {
    id: number;
    name: string;
    maker: string;
    featured: boolean;
    percent: number | null;
}

interface Choice {
    role: Role;
    auto: string;
    chosen: number | null;
    offers: Offer[];
}

const AUTO = 'auto';

const jobs = (): Record<Role, [string, string?]> => ({
    research: [t('Deep research')],
    image: [t('New pictures'), t('For one picture')],
    image_edit: [t('Photo editing'), t('For one change')],
    video: [t('Video'), t('For 5 seconds')],
    music: [t('Music'), t('For one song')],
    speech: [t('Reading aloud'), t('For 1000 letters')],
});

function share(percent: number | null) {
    if (percent === null) {
        return null;
    }
    if (percent > 100) {
        return t('more than you have');
    }

    return percent < 1 ? t('less than 1 %') : t('about :percent %', { percent: Math.round(percent) });
}

/** The same with the words of what it is a share of. */
function shareOf(percent: number | null, trial: boolean) {
    const some = share(percent);
    if (some === null || percent === null || percent > 100) {
        return some ?? t('unknown');
    }

    return trial ? t(':share of the trial', { share: some }) : t(':share of the plan', { share: some });
}

interface ModelsProps {
    models: Model[];
    choices: Choice[];
    trial: boolean;
}

export default function Models({ models, choices, trial }: ModelsProps) {
    return (
        <Sectioned title={t('Settings')} sections={useMySections()}>
            <Head title={t('Models')} />
            <div className="grid max-w-5xl grid-cols-1 items-start gap-x-12 gap-y-10 xl:grid-cols-2">
                {models.length === 0 && choices.length === 0 && (
                    <p className="text-muted-foreground">{t('No models are available yet.')}</p>
                )}
                {models.length > 0 && <ShortList models={models} />}
                {choices.length > 0 && (
                    <section>
                        <SectionHead title={t('For tasks')} />
                        <ul className="divide-y border-y">
                            {choices.map((choice) => (
                                <Fragment key={choice.role}>
                                    <Row
                                        choice={choice}
                                        trial={trial}
                                        onChoose={(id) => void chooseModel(choice.role, id)}
                                    />
                                    {choice.role === 'speech' && <VoiceRow key={choice.chosen ?? choice.auto} />}
                                </Fragment>
                            ))}
                        </ul>
                    </section>
                )}
            </div>
        </Sectioned>
    );
}

function ShortList({ models }: { models: Model[] }) {
    // A model that was just switched off stays in its place, so it can be switched on again.
    const [met, setMet] = useState(() => new Set(models.filter((model) => model.shown).map((model) => model.id)));

    function show(model: Model, shown: boolean) {
        setMet(new Set(met).add(model.id));
        void showModel(model.id, shown);
    }

    return (
        <section>
            <SectionHead title={t('In the chat')}>
                <Popover>
                    <PopoverTrigger render={<Button variant="outline" size="sm" />}>{t('All models')}</PopoverTrigger>
                    <PopoverContent
                        align="end"
                        className="w-80 max-w-[calc(100vw-24px)] p-0"
                        aria-label={t('All models')}
                    >
                        <Command>
                            <CommandInput placeholder={t('Find a model')} />
                            <CommandList className="max-h-[min(24rem,calc(var(--available-height)-3.5rem))] p-1">
                                <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                                {models.map((model) => (
                                    <CommandItem
                                        key={model.id}
                                        value={String(model.id)}
                                        keywords={[model.name, model.maker]}
                                        data-checked={model.shown}
                                        disabled={model.main}
                                        onSelect={() => show(model, !model.shown)}
                                    >
                                        <Name name={model.name} about={model.maker} />
                                    </CommandItem>
                                ))}
                            </CommandList>
                        </Command>
                    </PopoverContent>
                </Popover>
            </SectionHead>
            <ul className="divide-y border-y">
                {models
                    .filter((model) => model.featured || model.shown || met.has(model.id))
                    .map((model) => (
                        <li key={model.id} className="flex min-h-13 items-center gap-3">
                            <span className={cn('min-w-0 grow truncate', !model.shown && 'text-muted-foreground')}>
                                {model.name}
                            </span>
                            <IconButton
                                label={t('Start new chats with :name', { name: model.name })}
                                aria-pressed={model.main}
                                onClick={() => void chooseModel('chat', model.main ? null : model.id)}
                            >
                                <StarIcon className={model.main ? 'fill-brand text-brand' : 'text-muted-foreground'} />
                            </IconButton>
                            <Switch
                                aria-label={model.name}
                                checked={model.shown}
                                disabled={model.main}
                                onCheckedChange={(shown) => show(model, shown)}
                            />
                        </li>
                    ))}
            </ul>
        </section>
    );
}

interface RowProps {
    choice: Choice;
    trial: boolean;
    onChoose: (id: number | null) => void;
}

function Row({ choice, trial, onChoose }: RowProps) {
    const [name, about] = jobs()[choice.role];
    const [open, setOpen] = useState(false);
    const current = choice.offers.find((offer) => offer.id === choice.chosen);
    const now = current?.name ?? t('Auto · :name', { name: choice.auto });
    const auto = choice.offers.find((offer) => offer.name === choice.auto);
    const groups = [
        { title: t('We recommend'), offers: choice.offers.filter((offer) => offer.featured) },
        { title: t('All models'), offers: choice.offers.filter((offer) => !offer.featured) },
    ].filter((group) => group.offers.length > 0);

    function pick(id: number | null) {
        setOpen(false);
        if (id !== choice.chosen) {
            onChoose(id);
        }
    }

    return (
        <li className="flex items-center gap-x-4 gap-y-2 py-3 max-sm:flex-wrap">
            <div className="min-w-0 max-sm:w-full sm:flex-1">
                <h3 className="font-medium">{name}</h3>
                {about && (
                    <p className="text-[13px] text-balance text-muted-foreground">
                        {about}: {shareOf((current ?? auto)?.percent ?? null, trial)}
                    </p>
                )}
            </div>
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger
                    render={<Button variant="outline" className="w-56 shrink-0 justify-between max-sm:w-full" />}
                    aria-label={`${name}: ${now}`}
                >
                    <span className="truncate">{now}</span>
                    <ChevronDownIcon className="text-muted-foreground" />
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 max-w-[calc(100vw-24px)] p-0" aria-label={name}>
                    <Command defaultValue={String(choice.chosen ?? AUTO)}>
                        <CommandInput placeholder={t('Find a model')} />
                        <CommandList className="max-h-[min(24rem,calc(var(--available-height)-3.5rem))] p-1">
                            <CommandEmpty>{t('Nothing found')}</CommandEmpty>
                            <CommandItem
                                value={AUTO}
                                keywords={[t('Auto')]}
                                data-checked={choice.chosen === null}
                                onSelect={() => pick(null)}
                            >
                                <Name name={t('Auto')} about={t('Now it is :name', { name: choice.auto })} />
                            </CommandItem>
                            {groups.map(({ title, offers }) => (
                                <CommandGroup key={title} heading={title} className="p-0">
                                    {offers.map((offer) => (
                                        <CommandItem
                                            key={offer.id}
                                            value={String(offer.id)}
                                            keywords={[offer.name, offer.maker]}
                                            data-checked={offer.id === choice.chosen}
                                            onSelect={() => pick(offer.id)}
                                        >
                                            <Name name={offer.name} about={offer.maker} />
                                            <span className="shrink-0 grow text-end text-xs text-muted-foreground">
                                                {share(offer.percent)}
                                            </span>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            ))}
                        </CommandList>
                    </Command>
                </PopoverContent>
            </Popover>
        </li>
    );
}

/** Every model that reads aloud has voices of its own. */
function VoiceRow() {
    const [voices, setVoices] = useState<{ names: string[]; now: string }>();
    const [asking, setAsking] = useState(false);

    useEffect(() => {
        const abort = new AbortController();
        // Without a list the model goes on in its usual voice.
        send<{ names: string[]; now: string }>('GET', '/settings/voice', undefined, abort.signal).then(
            setVoices,
            () => undefined,
        );

        return () => abort.abort();
    }, []);

    if (!voices) {
        return null;
    }

    async function choose(voice: string | null) {
        if (!voices || !voice) {
            return;
        }
        setVoices({ ...voices, now: voice });
        try {
            await send('PUT', '/settings/voice', { voice });
        } catch (error) {
            setVoices(voices);
            toast.error(reason(error));
        }
    }

    async function listen() {
        setAsking(true);
        try {
            await playSample('/settings/voice/sample');
        } catch (error) {
            toast.error(reason(error));
        }
        setAsking(false);
    }

    return (
        <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5">
            <h3 className="font-medium">{t('Voice')}</h3>
            <div className="flex w-64 gap-2 max-sm:w-full">
                <Button variant="outline" size="icon" aria-label={t('Listen')} disabled={asking} onClick={listen}>
                    {asking ? <LoaderCircleIcon className="animate-spin" /> : <Volume2Icon />}
                </Button>
                <Select value={voices.now} onValueChange={choose}>
                    <SelectTrigger className="min-w-0 flex-1" aria-label={t('Voice')}>
                        <SelectValue className="truncate" />
                    </SelectTrigger>
                    <SelectContent alignItemWithTrigger={false} className="max-h-80">
                        {voices.names.map((name) => (
                            <SelectItem key={name} value={name}>
                                {name}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>
        </li>
    );
}

function Name({ name, about }: { name: string; about: string }) {
    return (
        <span className="flex min-w-0 flex-col">
            <span className="truncate">{name}</span>
            {about && <span className="truncate text-xs text-muted-foreground">{about}</span>}
        </span>
    );
}
