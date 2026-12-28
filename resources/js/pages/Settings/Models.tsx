import { Head, router } from '@inertiajs/react';
import { ChevronDownIcon, LoaderCircleIcon, Volume2Icon } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { toast } from 'sonner';

import { SectionHead, Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import { playSample } from '@/lib/player';

type Role = 'image' | 'image_edit' | 'video' | 'music' | 'speech';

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

const jobs = (): Record<Role, [string, string]> => ({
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

export default function Models({ choices, trial }: { choices: Choice[]; trial: boolean }) {
    async function choose(role: Role, model_id: number | null) {
        try {
            await send('PUT', `/settings/models/${role}`, { model_id });
            router.reload({ only: ['choices'] });
        } catch (error) {
            toast.error(reason(error));
        }
    }

    return (
        <Sectioned title={t('Settings')} sections={useMySections()}>
            <Head title={t('Models')} />
            <div className="max-w-2xl">
                <SectionHead title={t('Models for pictures, video and sound')} />
                <p className="-mt-1 mb-5 text-muted-foreground">
                    {t(
                        'The chat uses them by itself. Leave “Auto” and we choose, or take one you like. For one time just name it in the chat: “make it in Veo”.',
                    )}
                </p>
                <ul className="divide-y border-y">
                    {choices.map((choice) => (
                        <Fragment key={choice.role}>
                            <Row choice={choice} onChoose={(id) => choose(choice.role, id)} />
                            {choice.role === 'speech' && <VoiceRow key={choice.chosen ?? choice.auto} />}
                        </Fragment>
                    ))}
                </ul>
                <p className="mt-3 text-[13px] text-muted-foreground">
                    {trial
                        ? t('The share shows how much of your trial it takes.')
                        : t('The share shows how much of your plan for a month it takes.')}
                </p>
            </div>
        </Sectioned>
    );
}

function Row({ choice, onChoose }: { choice: Choice; onChoose: (id: number | null) => void }) {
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
        <li className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 py-3.5">
            <div>
                <h3 className="font-medium">{name}</h3>
                <p className="text-[13px] text-muted-foreground">
                    {about}: {share((current ?? auto)?.percent ?? null) ?? t('unknown')}
                </p>
            </div>
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger
                    render={<Button variant="outline" className="w-64 justify-between max-sm:w-full" />}
                    aria-label={`${name}: ${now}`}
                >
                    <span className="truncate">{now}</span>
                    <ChevronDownIcon className="text-muted-foreground" />
                </PopoverTrigger>
                <PopoverContent align="end" className="w-80 max-w-[calc(100vw-24px)] p-0" aria-label={name}>
                    <Command defaultValue={String(choice.chosen ?? AUTO)}>
                        <CommandInput placeholder={t('Find a model')} />
                        <CommandList className="max-h-96 p-1">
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
            <div>
                <h3 className="font-medium">{t('Voice')}</h3>
                <p className="text-[13px] text-muted-foreground">{t('It reads the answers and talks with you.')}</p>
            </div>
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
