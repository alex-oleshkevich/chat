import { useState } from 'react';
import { DownloadIcon, FileTextIcon, LinkIcon } from 'lucide-react';

import { Pill } from '@/components/pill';
import { Segments } from '@/components/segments';
import { t } from '@/lib/i18n';

const frame = 'rounded-3xl bg-background p-5 shadow-lift sm:p-7';

export function TwoAnswers({ models }: { models: string[] }) {
    const [first = t('First model'), second = t('Second model')] = models;
    const [shown, setShown] = useState<'first' | 'second'>('first');

    return (
        <div className={frame}>
            <p className="ms-auto w-fit max-w-[85%] rounded-2xl bg-muted px-4 py-2.5">
                {t('Is it better to repair a ten-year-old boiler or replace it?')}
            </p>
            <p className="mt-6 min-h-36 text-[15.5px] leading-relaxed sm:min-h-28">
                {shown === 'first'
                    ? t(
                          'Replace it if the repair costs more than a third of a new one. After ten years the heat exchanger is usually next, and parts for old models get harder to find.',
                      )
                    : t(
                          'Repair it once, if the fault is the pump or a sensor: those are cheap and last for years. Ask for the efficiency reading first. Below 80 percent, a new boiler pays for itself.',
                      )}
            </p>
            <div className="mt-4 *:flex-wrap">
                <Segments
                    label={t('Whose answer to show')}
                    value={shown}
                    options={{ first, second }}
                    onChange={setShown}
                />
            </div>
        </div>
    );
}

const letters = {
    first: () =>
        t(
            'Dear customer, we inform you that prices will rise by 6 percent from the first of March due to supplier costs.',
        ),
    second: () =>
        t(
            'From the first of March our prices go up by 6 percent: flour and butter cost us more. Your standing order keeps the old price until summer.',
        ),
};

export function Versions() {
    const [shown, setShown] = useState<keyof typeof letters>('second');

    return (
        <div className={frame}>
            <div className="flex flex-wrap items-center gap-3">
                <FileTextIcon aria-hidden className="size-5 text-muted-foreground" />
                <p className="flex-1 font-semibold tracking-tight">{t('Letter about new prices')}</p>
                <Segments
                    label={t('Version')}
                    value={shown}
                    options={{ first: t('Version 1'), second: t('Version 2') }}
                    onChange={setShown}
                />
            </div>
            <p className="mt-6 min-h-40 text-[17px] leading-relaxed sm:min-h-32">{letters[shown]()}</p>
            <p className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
                {['PDF', 'Word'].map((kind) => (
                    <span key={kind} className="flex items-center gap-1.5">
                        <DownloadIcon aria-hidden className="size-4" />
                        {kind}
                    </span>
                ))}
                <span className="flex items-center gap-1.5">
                    <LinkIcon aria-hidden className="size-4" />
                    {t('Link for a client')}
                </span>
            </p>
        </div>
    );
}

type Consent = 'always' | 'ask' | 'never';

export function Consents() {
    const [rules, setRules] = useState<Consent[]>(['always', 'ask', 'never']);
    const actions = [t('Read invoices'), t('Send a message to a client'), t('Delete a client')];
    const options = { always: t('Always'), ask: t('Ask me'), never: t('Never') };

    return (
        <div className={frame}>
            <p className="font-semibold tracking-tight">{t('What it may do by itself')}</p>
            <ul className="mt-3">
                {actions.map((action, index) => (
                    <li
                        key={action}
                        className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b py-4 last:border-0 last:pb-0"
                    >
                        <span>{action}</span>
                        <Segments
                            label={action}
                            value={rules[index]}
                            options={options}
                            onChange={(rule) => setRules(rules.with(index, rule))}
                        />
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function Together() {
    const lines = [
        { name: 'Marta', text: t('Three quotes from suppliers are in the chat. Which one do we take?') },
        { name: 'Ivan', text: t('Compare them with delivery included, the second one hides it.') },
    ];

    return (
        <div className={frame}>
            <ul className="flex flex-col gap-4">
                {lines.map(({ name, text }) => (
                    <li key={name} className="flex gap-3">
                        <span
                            aria-hidden
                            className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold"
                        >
                            {name[0]}
                        </span>
                        <div>
                            <p className="text-sm text-muted-foreground">{name}</p>
                            <p>{text}</p>
                        </div>
                    </li>
                ))}
            </ul>
            <p className="mt-5 border-t pt-5 text-[15.5px] leading-relaxed">
                {t(
                    'With delivery the second quote becomes the most expensive. The first one wins by 140 €, but only if you order before the 20th.',
                )}
            </p>
            <p className="mt-5 flex flex-wrap gap-2">
                <Pill>{t('2 people write here')}</Pill>
                <Pill tone="brand">{t('Client reads by a link')}</Pill>
            </p>
        </div>
    );
}
