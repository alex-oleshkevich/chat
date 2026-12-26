import { useState, type ReactNode } from 'react';

import { AskBox } from '@/components/chat/ask-card';
import { Bubble } from '@/components/chat/bubble';
import { Answers, DrawnForm } from '@/components/chat/drawn-form';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { describe, type Cadence } from '@/lib/cadence';
import { t } from '@/lib/i18n';
import type { Form, FormAnswer } from '@/types';
import { cn } from 'cn';

const MONDAYS: Cadence = { every: 'week', time: '09:00', weekdays: [1], month_day: 1 };

const scenes = {
    quote: { asks: () => t('Help me quote a kitchen renovation'), Scene: Quote },
    reminder: { asks: () => t('Remind Olena about the unpaid invoice'), Scene: Reminder },
    prices: { asks: () => t('Watch the prices of three competitors'), Scene: Prices },
    menu: { asks: () => t('Make a price list for our bakery'), Scene: Menu },
};

type Name = keyof typeof scenes;

const names = Object.keys(scenes) as Name[];

export function Stage() {
    const [shown, setShown] = useState<Name>('quote');
    const { asks, Scene } = scenes[shown];

    return (
        <section
            aria-label={t('Try it here')}
            className="grid overflow-hidden rounded-3xl bg-background shadow-float md:grid-cols-[17rem_1fr]"
        >
            <nav
                aria-label={t('Examples')}
                className="flex gap-1 overflow-x-auto border-b bg-muted p-3 md:flex-col md:border-e md:border-b-0 md:p-4"
            >
                {names.map((name) => (
                    <button
                        key={name}
                        type="button"
                        aria-pressed={shown === name}
                        className={cn(
                            'min-h-11 w-56 shrink-0 rounded-xl px-3.5 py-2.5 text-start leading-snug text-muted-foreground hover:text-foreground md:w-full',
                            shown === name && 'bg-card font-medium text-foreground shadow-lift',
                        )}
                        onClick={() => setShown(name)}
                    >
                        {scenes[name].asks()}
                    </button>
                ))}
                <p className="mt-auto hidden px-3.5 pt-6 text-[13px] text-muted-foreground md:block">
                    {t('This is not a picture. Fill it in, press the buttons: inside it works the same way.')}
                </p>
            </nav>
            <div className="flex min-h-[34rem] flex-col gap-6 px-4 py-6 sm:px-8 md:py-8" aria-live="polite">
                <div className="flex justify-end">
                    <Bubble text={asks()} />
                </div>
                <div className="flex w-full max-w-[640px] flex-col gap-3 text-[15.5px] leading-relaxed">
                    <Scene key={shown} />
                </div>
            </div>
        </section>
    );
}

function Again({ onClick, children }: { onClick: () => void; children: ReactNode }) {
    return (
        <Button variant="outline" size="sm" className="self-start" onClick={onClick}>
            {children}
        </Button>
    );
}

function kitchen(): Form {
    return {
        action: t('Make the quote'),
        data: { work: ['plan', 'tiles'], pace: 'usual', size: 12 },
        components: [
            { id: 'root', component: 'Column', children: ['work', 'row', 'total'] },
            {
                id: 'work',
                component: 'ChoicePicker',
                variant: 'multipleSelection',
                label: t('What is included'),
                value: { path: '/work' },
                options: [
                    { value: 'plan', label: t('Design'), hint: t('Drawings and a 3D view'), amount: 900 },
                    { value: 'tiles', label: t('Tiling'), hint: t('Floor and splashback'), amount: 1400 },
                    { value: 'pipes', label: t('Plumbing'), hint: t('Sink and dishwasher'), amount: 650 },
                    { value: 'power', label: t('Electrics'), hint: t('Sockets and lights'), amount: 780 },
                ],
            },
            { id: 'row', component: 'Row', children: ['size', 'pace'] },
            {
                id: 'size',
                component: 'Slider',
                label: t('Kitchen size'),
                unit: 'm²',
                min: 5,
                max: 40,
                value: { path: '/size' },
            },
            {
                id: 'pace',
                component: 'ChoicePicker',
                label: t('How soon'),
                value: { path: '/pace' },
                options: [
                    { value: 'usual', label: t('6 weeks') },
                    { value: 'fast', label: t('3 weeks'), amount: 600 },
                ],
            },
            { id: 'total', component: 'Total', label: t('Total for the client'), unit: '€', base: 0 },
        ],
    };
}

function Quote() {
    const [answers, setAnswers] = useState<FormAnswer[]>();

    if (answers) {
        return (
            <>
                <div className="flex justify-end">
                    <Answers answers={answers} />
                </div>
                <p>
                    {t(
                        'The quote is ready as a document: the work by item, the dates and the total. Change any line by hand or tell me what to change, then download it as PDF or Word.',
                    )}
                </p>
                <Again onClick={() => setAnswers(undefined)}>{t('Fill it in again')}</Again>
            </>
        );
    }

    return (
        <>
            <p>{t('Choose what the client needs. The total adds up as you go.')}</p>
            <DrawnForm
                callId="quote"
                form={kitchen()}
                sent={undefined}
                onSend={(question) => setAnswers(question.form?.answers)}
            />
        </>
    );
}

function Reminder() {
    const [allowed, setAllowed] = useState<boolean>();
    const ask = {
        title: t('Send a message'),
        rows: [
            { label: t('To'), value: 'Olena' },
            {
                label: t('Text'),
                value: t('Hello Olena! Invoice 214 was due on Friday. Could you check if the payment went out?'),
            },
        ],
        to: 'Intercom',
        destroys: false,
        seen_by_all: false,
    };

    return (
        <>
            <p>{t('I found invoice 214, three days late. Here is what I am going to send.')}</p>
            <AskBox ask={ask} decided={allowed !== undefined} onDecide={setAllowed} />
            {allowed !== undefined && (
                <>
                    <p>
                        {allowed
                            ? t('Sent. If there is no answer by Thursday, remind me and I will write again.')
                            : t('Nothing was sent. Tell me what to change in the message.')}
                    </p>
                    <Again onClick={() => setAllowed(undefined)}>{t('Decide again')}</Again>
                </>
            )}
        </>
    );
}

const shops = [
    { name: 'Nord', was: 189, now: 169 },
    { name: 'Casa', was: 175, now: 175 },
    { name: 'Lumo', was: 199, now: 209 },
];

function Prices() {
    const [on, setOn] = useState(true);

    return (
        <>
            <p>{t('It will run by itself and write to you only if a price has changed.')}</p>
            <div className="rounded-2xl border bg-card">
                <label className="flex items-center gap-4 border-b p-5">
                    <span className="flex-1">
                        <span className="block font-semibold tracking-tight">{t('Prices of competitors')}</span>
                        <span className="block text-sm text-muted-foreground">
                            {on ? describe(MONDAYS) : t('Paused, nothing will run')}
                        </span>
                    </span>
                    <Switch checked={on} onCheckedChange={setOn} aria-label={t('Prices of competitors')} />
                </label>
                <table className="w-full text-sm tabular-nums">
                    <caption className="px-5 pt-4 text-start text-muted-foreground">
                        {t('What the last run found')}
                    </caption>
                    <thead className="sr-only">
                        <tr>
                            <th>{t('Shop')}</th>
                            <th>{t('Was')}</th>
                            <th>{t('Now')}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {shops.map((shop) => (
                            <tr key={shop.name} className="border-b last:border-0">
                                <th scope="row" className="px-5 py-3 text-start font-medium">
                                    {shop.name}
                                </th>
                                <td className="py-3 text-end text-muted-foreground">
                                    {shop.was === shop.now ? t('no change') : <s>{`${shop.was} €`}</s>}
                                </td>
                                <td className="w-24 px-5 py-3 text-end font-medium">{`${shop.now} €`}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </>
    );
}

const papers = {
    plain: 'bg-white text-neutral-900',
    night: 'bg-neutral-900 text-neutral-50',
    berry: 'bg-rose-900 text-rose-50',
};

type Paper = keyof typeof papers;

function Menu() {
    const [paper, setPaper] = useState<Paper>('berry');
    const colors: Record<Paper, string> = { plain: t('White'), night: t('Black'), berry: t('Cherry') };
    const goods: [string, string][] = [
        [t('Sourdough loaf'), '5.40'],
        [t('Butter croissant'), '2.80'],
        [t('Cherry bun'), '3.20'],
        [t('Rye with seeds'), '6.10'],
    ];

    return (
        <>
            <p>{t('Here is the page. Click any words to change them, or pick another color.')}</p>
            <div className={cn('rounded-2xl p-6 shadow-lift sm:p-10', papers[paper])}>
                <h3
                    contentEditable
                    suppressContentEditableWarning
                    spellCheck={false}
                    className="rounded-md text-3xl font-semibold tracking-tight outline-offset-4 sm:text-4xl"
                >
                    {t('Baked this morning')}
                </h3>
                <dl className="mt-8 grid gap-3">
                    {goods.map(([good, price]) => (
                        <div key={good} className="flex justify-between gap-6 border-b border-current/20 pb-3">
                            <dt
                                contentEditable
                                suppressContentEditableWarning
                                spellCheck={false}
                                className="rounded-md outline-offset-4"
                            >
                                {good}
                            </dt>
                            <dd
                                contentEditable
                                suppressContentEditableWarning
                                spellCheck={false}
                                className="rounded-md tabular-nums outline-offset-4"
                            >
                                {price}
                            </dd>
                        </div>
                    ))}
                </dl>
            </div>
            <div role="group" aria-label={t('Background')} className="flex gap-2">
                {(Object.keys(papers) as Paper[]).map((name) => (
                    <button
                        key={name}
                        type="button"
                        aria-label={colors[name]}
                        aria-pressed={paper === name}
                        className={cn(
                            'size-9 rounded-full shadow-lift aria-pressed:ring-2 aria-pressed:ring-ring aria-pressed:ring-offset-2 aria-pressed:ring-offset-background pointer-coarse:size-11',
                            papers[name],
                        )}
                        onClick={() => setPaper(name)}
                    />
                ))}
            </div>
        </>
    );
}
