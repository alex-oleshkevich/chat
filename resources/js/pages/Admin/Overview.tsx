import { Head, Link } from '@inertiajs/react';
import { ThumbsDownIcon, ThumbsUpIcon, TriangleAlertIcon } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { AdminHead } from '@/components/admin-layout';
import { Segments } from '@/components/segments';
import { kindName, ProjectCosts, type Costs } from '@/components/spending-report';
import { locale, money, shortDate, t } from '@/lib/i18n';
import { cn } from 'cn';

interface Share {
    id: number | null;
    name: string;
    calls: number;
    cost_nano: number;
}

interface Opinion {
    name: string;
    good: number;
    bad: number;
    wrong: number;
    missed: number;
    long: number;
}

interface Day {
    day: string;
    cost_nano: number;
    answers: number;
    people: number;
}

interface OverviewProps {
    costs: Costs;
    overview: {
        totals: {
            paid_accounts: number;
            computer_seconds: number;
            cost_today: number;
            cost_month: number;
            cost_before: number;
            answers_month: number;
            answers_before: number;
            failed_month: number;
            active_day: number;
            active_month: number;
            accounts: number;
            accounts_week: number;
        };
        days: Day[];
        people: Share[];
        models: Share[];
        kinds: Share[];
        opinions: Opinion[];
        troubles: { name: string; problem: string }[];
        balance_nano: number | null;
        counts: { since: number; theirs_nano: number; ours_nano: number } | null;
    };
}

const DAYS = 30;
const FIGURE_LINK = 'pointer-coarse:flex pointer-coarse:min-h-10 pointer-coarse:items-center';
const number = (value: number) => value.toLocaleString(locale());

function change(now: number, before: number) {
    if (before === 0) {
        return t('nothing to compare with yet');
    }
    const percent = Math.round((now / before - 1) * 100);

    return t(':percent to the same days last month', {
        percent: `${percent > 0 ? '+' : percent < 0 ? '−' : ''}${Math.abs(percent)}%`,
    });
}

export default function Overview({ overview, costs }: OverviewProps) {
    const { totals, days, people, models, kinds, opinions, troubles, balance_nano, counts } = overview;

    return (
        <>
            <Head title={t('Overview')} />
            <AdminHead title={t('Overview')} />
            {troubles.length > 0 && (
                <section role="alert" className="mb-6 rounded-2xl bg-destructive-soft px-5 py-4 text-destructive">
                    <h2 className="flex items-center gap-2 font-medium">
                        <TriangleAlertIcon className="size-4" />
                        {t('Needs your attention')}
                    </h2>
                    <ul className="mt-1.5">
                        {troubles.map((trouble) => (
                            <li className="wrap-anywhere" key={`${trouble.name} ${trouble.problem}`}>
                                {trouble.name}: {trouble.problem}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            <h2 className="mb-3 font-semibold">{t('Spent this month')}</h2>
            <ProjectCosts costs={costs} />
            <dl className="grid grid-cols-2 overflow-hidden rounded-2xl border lg:grid-cols-4">
                <Figure
                    name={t('AI · all keys this month')}
                    value={money(totals.cost_month)}
                    about={change(totals.cost_month, totals.cost_before)}
                />
                <Figure
                    name={t('AI · all keys today')}
                    value={money(totals.cost_today)}
                    about={
                        balance_nano === null
                            ? t('the balance is unknown')
                            : t(':sum left with the providers', { sum: money(balance_nano) })
                    }
                />
                <Figure
                    name={t('Worked with us this month')}
                    value={number(totals.active_month)}
                    about={t(':today today, :all accounts, :fresh new this week', {
                        today: number(totals.active_day),
                        all: number(totals.accounts),
                        fresh: number(totals.accounts_week),
                    })}
                />
                <Figure
                    name={t('Answers this month')}
                    value={number(totals.answers_month)}
                    about={
                        totals.failed_month > 0
                            ? t(':count failed', { count: number(totals.failed_month) })
                            : change(totals.answers_month, totals.answers_before)
                    }
                />
            </dl>
            {counts && <Counts {...counts} />}
            <div className="mt-4 flex flex-wrap gap-6 text-sm">
                <Link href="/admin/accounts" className={FIGURE_LINK}>
                    {t('Paid subscriptions')} · {number(totals.paid_accounts)}
                </Link>
                <Link href="/admin/plans" className={FIGURE_LINK}>
                    {t('Computer hours')} · {(totals.computer_seconds / 3600).toFixed(2)}
                </Link>
            </div>
            <Chart days={days} />
            <div className="mt-12 grid grid-cols-1 gap-x-12 gap-y-10 lg:grid-cols-2">
                <Shares
                    title={t('Customers')}
                    items={people}
                    name={(item) => (
                        <Link
                            href={`/admin/accounts/${item.id}`}
                            className="hover:underline pointer-coarse:block pointer-coarse:truncate pointer-coarse:leading-10"
                        >
                            {item.name}
                        </Link>
                    )}
                />
                <Shares title={t('Models')} items={models} name={(item) => item.name} />
                <Shares title={t('What for')} items={kinds} name={(item) => kindName(item.name)} />
                <Opinions items={opinions} />
            </div>
        </>
    );
}

function Figure({ name, value, about }: { name: string; value: string; about: string }) {
    return (
        <div className="-ms-px -mt-px flex flex-col gap-1 border-s border-t px-5 py-4">
            <dt className="text-[13px] text-muted-foreground">{name}</dt>
            <dd className="text-[26px] leading-tight font-semibold tracking-tight tabular-nums">{value}</dd>
            <dd className="text-[13px] text-muted-foreground">{about}</dd>
        </div>
    );
}

const FAIR_DIFFERENCE = { part: 0.05, nano: 500_000_000 };

/** The provider counts the money by itself, so a mistake in our count shows up here. */
function Counts({ since, theirs_nano, ours_nano }: NonNullable<OverviewProps['overview']['counts']>) {
    const difference = Math.abs(ours_nano - theirs_nano);
    const differs = difference > theirs_nano * FAIR_DIFFERENCE.part;
    const wrong = differs && difference > FAIR_DIFFERENCE.nano;

    return (
        <p className={cn('mt-4 text-[13px]', wrong ? 'text-destructive' : 'text-muted-foreground')}>
            {t('Since :date the provider counted :theirs, and we wrote down :ours.', {
                date: shortDate(since),
                theirs: money(theirs_nano),
                ours: money(ours_nano),
            })}{' '}
            {wrong
                ? t('The difference is too large. Check whether the key is used somewhere else.')
                : differs
                  ? t('It is too early to compare: the provider counts with a delay.')
                  : t('The counts agree.')}
        </p>
    );
}

type Measure = 'cost_nano' | 'answers' | 'people';

function Chart({ days }: { days: Day[] }) {
    const [measure, setMeasure] = useState<Measure>('cost_nano');
    const show = (value: number) => (measure === 'cost_nano' ? money(value) : number(value));
    const byDay = new Map(days.map((day) => [day.day, day[measure]]));
    const highest = Math.max(1, ...byDay.values());
    const today = Date.now();
    const line = Array.from({ length: DAYS }, (_, index) => {
        const date = new Date(today - (DAYS - 1 - index) * 86_400_000);

        return {
            name: date.toLocaleDateString(locale(), { day: 'numeric', month: 'long', timeZone: 'UTC' }),
            value: byDay.get(date.toISOString().slice(0, 10)) ?? 0,
        };
    });

    return (
        <section className="mt-10">
            <header className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-base font-semibold tracking-tight">{t('Last 30 days')}</h2>
                <Segments
                    label={t('What to show')}
                    value={measure}
                    options={{ cost_nano: t('Spending'), answers: t('Answers'), people: t('People') }}
                    onChange={setMeasure}
                />
            </header>
            <div className="flex gap-3">
                <div
                    aria-hidden
                    className="flex h-52 flex-col justify-between text-xs text-muted-foreground tabular-nums"
                >
                    <span>{show(highest)}</span>
                    <span>0</span>
                </div>
                <ol className="flex h-52 min-w-0 flex-1 items-end gap-0.5 border-b sm:gap-1">
                    {line.map((day, index) => (
                        <li key={day.name} className="group relative flex h-full flex-1 items-end">
                            <span className="sr-only">{`${day.name}: ${show(day.value)}`}</span>
                            <span
                                aria-hidden
                                className={cn(
                                    'pointer-events-none absolute bottom-full z-10 mb-1 hidden rounded-lg bg-primary px-2.5 py-1.5 text-xs whitespace-nowrap text-primary-foreground group-hover:block',
                                    index < DAYS / 2 ? 'start-0' : 'end-0',
                                )}
                            >
                                {day.name}: {show(day.value)}
                            </span>
                            {day.value > 0 && (
                                <span
                                    className="min-h-1 w-full rounded-t-[4px] bg-brand group-hover:opacity-70"
                                    style={{ height: `${(day.value / highest) * 100}%` }}
                                />
                            )}
                        </li>
                    ))}
                </ol>
            </div>
            <div aria-hidden className="mt-1.5 flex justify-between ps-12 text-xs text-muted-foreground">
                <span>{line[0].name}</span>
                <span>{t('today')}</span>
            </div>
        </section>
    );
}

function Opinions({ items }: { items: Opinion[] }) {
    return (
        <section>
            <h2 className="mb-2 text-base font-semibold tracking-tight">{t('How people rate answers')}</h2>
            {items.length === 0 && <p className="text-muted-foreground">{t('Nothing this month yet.')}</p>}
            <ol>
                {items.map(({ name, good, bad, wrong, missed, long }) => {
                    const reasons = [
                        [t('Mistakes in it'), wrong],
                        [t('Not what I asked'), missed],
                        [t('Too long'), long],
                    ].filter(([, count]) => count);

                    return (
                        <li key={name} className="relative flex items-center gap-4 py-2">
                            <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">{name}</span>
                                {reasons.length > 0 && (
                                    <span className="block text-[13px] text-muted-foreground">
                                        {reasons.map(([reason, count]) => `${reason} ${count}`).join(' · ')}
                                    </span>
                                )}
                            </span>
                            <span className="flex items-center gap-1 text-[13px] text-muted-foreground tabular-nums">
                                <ThumbsUpIcon aria-label={t('Good answer')} className="size-3.5" />
                                {number(good)}
                                <ThumbsDownIcon aria-label={t('Bad answer')} className="ms-2 size-3.5" />
                                {number(bad)}
                            </span>
                            <span className="w-20 text-end tabular-nums">
                                {Math.round((good / (good + bad)) * 100)}%
                            </span>
                            <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-accent">
                                <span
                                    className="block h-full bg-brand"
                                    style={{ width: `${(good / (good + bad)) * 100}%` }}
                                />
                            </span>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}

function Shares({ title, items, name }: { title: string; items: Share[]; name: (item: Share) => ReactNode }) {
    const total = items.reduce((sum, item) => sum + item.cost_nano, 0);

    return (
        <section>
            <h2 className="mb-2 text-base font-semibold tracking-tight">{title}</h2>
            {items.length === 0 && <p className="text-muted-foreground">{t('Nothing this month yet.')}</p>}
            <ol>
                {items.map((item) => (
                    <li key={item.id ?? item.name} className="relative flex items-center gap-4 py-2">
                        <span className="min-w-0 flex-1 truncate font-medium">{name(item)}</span>
                        <span className="text-[13px] text-muted-foreground tabular-nums">{number(item.calls)}</span>
                        <span className="w-20 text-end tabular-nums">{money(item.cost_nano)}</span>
                        <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-accent">
                            <span
                                className="block h-full bg-brand"
                                style={{ width: `${total > 0 ? (item.cost_nano / total) * 100 : 0}%` }}
                            />
                        </span>
                    </li>
                ))}
            </ol>
        </section>
    );
}
