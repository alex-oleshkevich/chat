import { Head, Link, usePage } from '@inertiajs/react';
import type { ReactNode } from 'react';
import { CheckIcon, MinusIcon } from 'lucide-react';

import { Consents, Together, TwoAnswers, Versions } from '@/components/landing/panels';
import { Stage } from '@/components/landing/stage';
import { LanguageSelect } from '@/components/language-select';
import { LegalLinks } from '@/components/legal-links';
import { Button } from '@/components/ui/button';
import { count, price, t, tn } from '@/lib/i18n';
import type { PlanCard } from '@/types';
import { cn } from 'cn';

const wide = 'mx-auto w-full max-w-6xl px-5 sm:px-8';

interface LandingProps {
    models: string[];
    plans: PlanCard[];
    signup_open: boolean;
    has_rules: boolean;
}

export default function Landing({ models, plans, signup_open, has_rules: hasRules }: LandingProps) {
    return (
        <div className="min-h-(--full) bg-canvas">
            <Head title={t('One chat for every AI model')} />
            <a
                href="#main"
                className="sr-only focus:not-sr-only focus:absolute focus:m-3 focus:rounded-lg focus:bg-background focus:px-4 focus:py-2"
            >
                {t('Skip to the content')}
            </a>
            <header className={cn(wide, 'flex h-18 items-center gap-2 sm:gap-7 pointer-coarse:max-lg:gap-2')}>
                <Link
                    href="/"
                    className="me-auto flex items-center gap-2.5 pointer-coarse:min-h-10 text-lg font-semibold tracking-tight"
                >
                    <img src="/favicon.svg" alt="" width={30} height={30} className="rounded-lg dark:invert" />
                    Chat
                </Link>
                <nav
                    aria-label={t('On this page')}
                    className="hidden gap-7 text-muted-foreground md:flex pointer-coarse:max-lg:hidden pointer-coarse:*:py-2.5"
                >
                    <a href="#features" className="hover:text-foreground">
                        {t('Features')}
                    </a>
                    <a href="#compare" className="hover:text-foreground">
                        {t('Comparison')}
                    </a>
                    {plans.length > 0 && (
                        <a href="#plans" className="hover:text-foreground">
                            {t('Plans')}
                        </a>
                    )}
                    <a href="#questions" className="hover:text-foreground">
                        {t('Questions')}
                    </a>
                </nav>
                <Button variant="ghost" size="lg" nativeButton={false} render={<Link href="/login" />}>
                    {t('Sign in')}
                </Button>
                {signup_open && (
                    <span className="hidden sm:block">
                        <Join />
                    </span>
                )}
            </header>

            <main id="main">
                <section className={cn(wide, 'pt-14 pb-12 sm:pt-24 sm:pb-16')}>
                    <h1 className="max-w-[17ch] text-[2.6rem] leading-[1.04] font-semibold tracking-[-0.035em] text-balance sm:text-7xl">
                        {t('One chat for every AI model you use')}
                    </h1>
                    <div className="mt-7 flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
                        <p className="max-w-[56ch] text-lg leading-relaxed text-pretty text-muted-foreground sm:text-xl">
                            {t(
                                'Ask, compare answers, make documents and pages, hand over the work that repeats. Change the model in the middle of a chat and nothing is lost.',
                            )}
                        </p>
                        {signup_open && (
                            <div className="shrink-0">
                                <Join />
                                <p className="mt-3 text-sm text-muted-foreground">
                                    {t('Creating an account is free. No card.')}
                                </p>
                            </div>
                        )}
                    </div>
                </section>

                <div className={wide}>
                    <Stage />
                </div>

                {models.length > 1 && (
                    <section className={cn(wide, 'pt-16')} aria-labelledby="models">
                        <h2 id="models" className="text-muted-foreground">
                            {t('Models you can choose today')}
                        </h2>
                        <ul className="mt-4 flex flex-wrap gap-x-7 gap-y-2 text-lg font-medium tracking-tight sm:text-xl">
                            {models.map((model) => (
                                <li key={model}>{model}</li>
                            ))}
                        </ul>
                    </section>
                )}

                <div id="features" className="scroll-mt-8 pt-24 sm:pt-36">
                    <Chapter
                        title={t('Ask, and check the answer')}
                        panel={<TwoAnswers models={models} />}
                        features={[
                            [
                                t('A second opinion in one click'),
                                t(
                                    'Ask another model the same question and switch between the answers. Continue from the one you like.',
                                ),
                            ],
                            [
                                t('Sources you can open'),
                                t(
                                    'When it searches the web, every claim points to the exact place in the page it came from.',
                                ),
                            ],
                            [
                                t('Your files'),
                                t('Drop in a PDF, a Word file, a spreadsheet or a photo and ask about what is inside.'),
                            ],
                            [
                                t('No waiting'),
                                t(
                                    'Write the next question while the answer is being written. It will be asked in its turn.',
                                ),
                            ],
                        ]}
                    />
                    <Chapter
                        title={t('Get a finished thing, not a wall of text')}
                        panel={<Versions />}
                        features={[
                            [
                                t('Documents, tables and pages'),
                                t(
                                    'They open next to the chat. Click any words and change them by hand, or ask for a change.',
                                ),
                            ],
                            [
                                t('Every version is kept'),
                                t('Go back to any of them. Nothing is overwritten without you.'),
                            ],
                            [
                                t('Real files'),
                                t('Download a document as PDF or Word and a table as Excel. The formatting stays.'),
                            ],
                            [
                                t('Pictures and videos'),
                                t(
                                    'Describe a picture or a short video, or upload a photo and say what to change in it.',
                                ),
                            ],
                        ]}
                    />
                    <Chapter
                        title={t('Hand over what repeats')}
                        panel={<Consents />}
                        features={[
                            [
                                t('Tasks'),
                                t(
                                    'Describe a task and when to do it. It runs by itself and writes to you only when there is something to say.',
                                ),
                            ],
                            [t('Skills'), t('Explain once how you like a thing done. Next time call it by its name.')],
                            [
                                t('Your services'),
                                t(
                                    'Connect Notion, Todoist, Airtable, PayPal and dozens more, so it works with your real data.',
                                ),
                            ],
                            [
                                t('You allow every step'),
                                t(
                                    'Before it sends, changes or deletes anything outside, it shows what exactly and waits for you.',
                                ),
                            ],
                        ]}
                    />
                    <Chapter
                        title={t('Work on it together')}
                        panel={<Together />}
                        features={[
                            [
                                t('Several people in one chat'),
                                t('Invite a colleague and write in the same chat, with the same files.'),
                            ],
                            [
                                t('A link for a client'),
                                t(
                                    'They read the chat or the document without an account. You close the link whenever you like.',
                                ),
                            ],
                            [
                                t('Private until you share'),
                                t(
                                    'People in your workspace do not see your chats. Each chat is opened by you, one by one.',
                                ),
                            ],
                            [
                                t('Memory you can read'),
                                t('It remembers what you told it to. See the whole list, correct a line or delete it.'),
                            ],
                        ]}
                    />
                </div>

                <Comparison />

                {plans.length > 0 && <Plans plans={plans} />}

                <section id="questions" className={cn(wide, 'scroll-mt-8 pt-24 sm:pt-36')}>
                    <div className="grid gap-10 lg:grid-cols-[1fr_2fr]">
                        <Big>{t('Questions people ask')}</Big>
                        <dl className="flex flex-col">
                            {questions().map(([question, answer]) => (
                                <div key={question} className="border-b py-6 first:pt-0 last:border-0">
                                    <dt className="text-lg font-semibold tracking-tight">{question}</dt>
                                    <dd className="mt-2 max-w-[64ch] text-pretty text-muted-foreground">{answer}</dd>
                                </div>
                            ))}
                        </dl>
                    </div>
                </section>

                <section className={cn(wide, 'pt-24 pb-24 sm:pt-36 sm:pb-32')}>
                    <h2 className="max-w-[20ch] text-4xl leading-[1.08] font-semibold tracking-[-0.03em] text-balance sm:text-6xl">
                        {t('Bring the task you have been putting off')}
                    </h2>
                    <div className="mt-9">
                        {signup_open ? (
                            <Join />
                        ) : (
                            <p>{t('New accounts are closed for now. Please come back later.')}</p>
                        )}
                    </div>
                </section>
            </main>

            <footer className="border-t">
                <div className={cn(wide, 'flex flex-wrap items-center gap-x-8 gap-y-4 py-8 text-muted-foreground')}>
                    <span className="me-auto">Chat</span>
                    <Link href="/login" className="hover:text-foreground pointer-coarse:py-2.5">
                        {t('Sign in')}
                    </Link>
                    {hasRules && <LegalLinks />}
                    <LanguageSelect />
                </div>
            </footer>
        </div>
    );
}

function Join() {
    return (
        <Button size="lg" className="h-12 px-6 text-base" nativeButton={false} render={<Link href="/register" />}>
            {t('Create an account')}
        </Button>
    );
}

function Big({ id, children }: { id?: string; children: ReactNode }) {
    return (
        <h2
            id={id}
            className="max-w-[18ch] text-3xl leading-[1.1] font-semibold tracking-[-0.03em] text-balance sm:text-[2.75rem]"
        >
            {children}
        </h2>
    );
}

interface ChapterProps {
    title: string;
    panel: ReactNode;
    features: [string, string][];
}

function Chapter({ title, panel, features }: ChapterProps) {
    return (
        <section className={cn(wide, 'pb-24 last:pb-0 sm:pb-36')}>
            <div className="grid items-end gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.25fr]">
                <div className="self-start">
                    <Big>{title}</Big>
                </div>
                <div className="min-w-0">{panel}</div>
            </div>
            <dl className="mt-12 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
                {features.map(([name, text]) => (
                    <div key={name}>
                        <dt className="font-semibold tracking-tight">{name}</dt>
                        <dd className="mt-1.5 text-pretty text-muted-foreground">{text}</dd>
                    </div>
                ))}
            </dl>
        </section>
    );
}

type Mark = boolean | string;

function rows(): [string, Mark, Mark, Mark, Mark][] {
    return [
        [t('Models of different companies in one chat'), true, t('only OpenAI'), t('only Anthropic'), t('only Google')],
        [
            t('Several people write in one chat'),
            true,
            t('no, closed in July 2026'),
            t('a copy by a link'),
            t('a copy by a link'),
        ],
        [t('Tasks on a schedule'), true, t('3 to 15, by plan'), true, t('up to 10')],
        [t('Work with your other services'), true, true, true, true],
        [t('Pictures from a description'), true, true, false, true],
        [t('Talking by voice'), t('you dictate, it reads aloud'), true, true, true],
        [t('Phone app'), t('not yet, works in the browser'), true, true, true],
    ];
}

const sources: [string, string][] = [
    ['ChatGPT, group chats', 'https://help.openai.com/en/articles/12703475-group-chats-in-chatgpt'],
    ['ChatGPT, scheduled tasks', 'https://help.openai.com/en/articles/10291617-scheduled-tasks-in-chatgpt'],
    ['Claude, sharing', 'https://support.claude.com/en/articles/10593882-share-and-unshare-chats'],
    ['Claude, scheduled tasks', 'https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork'],
    ['Claude, pictures', 'https://support.claude.com/en/articles/9002504-can-claude-produce-images'],
    ['Claude, voice', 'https://support.claude.com/en/articles/11101966-use-voice-mode'],
    ['Gemini, sharing', 'https://support.google.com/gemini/answer/13743730?hl=en'],
    ['Gemini, scheduled actions', 'https://support.google.com/gemini/answer/16316416?hl=en'],
    ['Gemini, voice', 'https://support.google.com/gemini/answer/15274899?hl=en'],
];

function Comparison() {
    const names = ['Chat', 'ChatGPT', 'Claude', 'Gemini'];

    return (
        <section id="compare" className={cn(wide, 'scroll-mt-8 pt-24 sm:pt-36')}>
            <Big id="compare-title">{t('How it differs from the others')}</Big>
            <p className="mt-5 max-w-[60ch] text-lg text-pretty text-muted-foreground">
                {t(
                    'They are good services, and most of their models are here too. The difference is what you can do around the answer.',
                )}
            </p>
            <div
                role="region"
                aria-labelledby="compare-title"
                // The table is wider than a phone, and a keyboard has to be able to scroll it.
                // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
                tabIndex={0}
                className="relative mt-10 overflow-x-auto rounded-3xl bg-background shadow-lift"
            >
                <table className="w-full min-w-[46rem] text-start">
                    <thead>
                        <tr className="border-b">
                            <th className="w-[30%] p-5 sm:ps-7">
                                <span className="sr-only">{t('Feature')}</span>
                            </th>
                            {names.map((name, index) => (
                                <th
                                    key={name}
                                    scope="col"
                                    className={cn('p-5 text-start font-semibold', index === 0 && 'bg-brand-soft')}
                                >
                                    {name}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {rows().map(([feature, ...marks]) => (
                            <tr key={feature} className="border-b last:border-0">
                                <th scope="row" className="p-5 text-start font-medium sm:ps-7">
                                    {feature}
                                </th>
                                {marks.map((mark, index) => (
                                    <td
                                        key={names[index]}
                                        className={cn(
                                            'p-5 align-top text-muted-foreground',
                                            index === 0 && 'bg-brand-soft text-foreground',
                                        )}
                                    >
                                        <Cell mark={mark} />
                                    </td>
                                ))}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <details className="mt-5 text-sm text-muted-foreground">
                <summary className="w-fit cursor-pointer hover:text-foreground pointer-coarse:py-2.5">
                    {t('Checked on 26 December 2026 in the help pages of these services')}
                </summary>
                <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2">
                    {sources.map(([name, url]) => (
                        <li key={url}>
                            <a
                                href={url}
                                rel="noreferrer"
                                target="_blank"
                                className="underline underline-offset-4 hover:text-foreground pointer-coarse:inline-block pointer-coarse:leading-10"
                            >
                                {name}
                            </a>
                        </li>
                    ))}
                </ul>
            </details>
        </section>
    );
}

function Plans({ plans }: { plans: PlanCard[] }) {
    const { own_keys_open, currency } = usePage().props;
    return (
        <section id="plans" className={cn(wide, 'scroll-mt-8 pt-24 sm:pt-36')}>
            <Big>{t('Pay for how much you do')}</Big>
            <p className="mt-5 max-w-[60ch] text-lg text-pretty text-muted-foreground">
                {t('Every plan has all the models and all the features. The only difference is how much fits in.')}{' '}
                {t('You can look around first, without a card.')}
            </p>
            <ul className="mt-10 grid gap-px overflow-hidden rounded-3xl bg-border shadow-lift sm:grid-cols-2 lg:grid-cols-4">
                {plans.map((plan) => (
                    <li key={plan.id} className="bg-background p-7">
                        <h3 className="text-lg font-semibold tracking-tight">{plan.name}</h3>
                        <p className="mt-1">
                            <span className="text-4xl font-semibold tracking-tight tabular-nums">
                                {price(plan.price_cents, currency)}
                            </span>{' '}
                            <span className="text-muted-foreground">{t('a month')}</span>
                        </p>
                        <ul className="mt-6 flex flex-col gap-2 text-muted-foreground">
                            <li>{t('about :count answers', { count: count(plan.answers) })}</li>
                            {plan.pictures !== null && (
                                <li>{t('or :count pictures', { count: count(plan.pictures) })}</li>
                            )}
                            <li>{t(':count GB for files', { count: plan.files_gb })}</li>
                            <li>{tn(plan.loops, ':count task on a schedule', ':count tasks on a schedule')}</li>
                        </ul>
                    </li>
                ))}
            </ul>
            {own_keys_open && (
                <p className="mt-6 max-w-[64ch] text-pretty text-muted-foreground">
                    <span className="font-medium text-foreground">
                        {t('Have your own key from OpenRouter, OpenAI, Anthropic, DeepSeek or xAI?')}
                    </span>{' '}
                    {t('Then you need no plan: the service is free, and you pay the owner of the model directly.')}
                </p>
            )}
        </section>
    );
}

function Cell({ mark }: { mark: Mark }) {
    if (typeof mark === 'string') {
        return mark;
    }
    const Icon = mark ? CheckIcon : MinusIcon;

    return (
        <>
            <Icon aria-hidden className="size-5" />
            <span className="sr-only">{mark ? t('Yes') : t('No')}</span>
        </>
    );
}

function questions(): [string, string][] {
    return [
        [
            t('Do I need accounts with OpenAI, Anthropic or Google?'),
            t('No. One account here is enough. Choose a model under the question and ask.'),
        ],
        [
            t('Who sees what I write?'),
            t(
                'You and the people you invited to that chat. To answer, your question goes to the company whose model you chose, and to nobody else’s model.',
            ),
        ],
        [
            t('Can it do something in my name without asking?'),
            t(
                'Only what you allowed. For each connected service you decide which actions run by themselves, which ask first and which are off.',
            ),
        ],
        [
            t('Can I take my work with me?'),
            t('Yes. Chats, documents and tables download as ordinary files at any time.'),
        ],
        [
            t('Does it work on a phone?'),
            t(
                'Yes, in the browser. You can put it on the home screen and get notifications. There is no separate app yet.',
            ),
        ],
    ];
}
