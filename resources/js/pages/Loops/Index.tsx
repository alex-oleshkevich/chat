import { Head, Link } from '@inertiajs/react';
import { CheckIcon, PauseIcon, PlusIcon, RepeatIcon, TriangleAlertIcon } from 'lucide-react';

import { Bar, Title } from '@/components/app-layout';
import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { dateTime, describe } from '@/lib/cadence';
import { money, t } from '@/lib/i18n';
import type { Loop, RunStatus } from '@/types';
import { cn } from 'cn';

const RUNS = 14;

interface Item extends Loop {
    runs: RunStatus[];
    month_cost_nano: number;
}

export default function Loops({ items }: { items: Item[] }) {
    const next = items
        .map((item) => item.next_at)
        .filter((at) => at !== null)
        .sort((one, other) => one - other)[0];
    const spent = items.reduce((total, item) => total + item.month_cost_nano, 0);

    return (
        <>
            <Head title={t('Loops')} />
            <Bar>
                <Title>{t('Loops')}</Title>
                <span className="hidden flex-1 text-muted-foreground md:block">
                    {t('tasks that repeat by themselves')}
                </span>
                <Button size="sm" nativeButton={false} render={<Link href="/loops/new" />}>
                    <PlusIcon />
                    {t('New loop')}
                </Button>
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-6">
                {items.length === 0 ? (
                    <Nothing />
                ) : (
                    <>
                        <p className="flex flex-wrap justify-end gap-x-6 pb-3 text-[13.5px] text-muted-foreground">
                            <span>{t('This month: :sum', { sum: money(spent) })}</span>
                            {next !== undefined && <span>{t('Next run: :time', { time: dateTime(next) })}</span>}
                        </p>
                        <table className="w-full text-start">
                            <thead className="hidden text-[13px] text-muted-foreground md:table-header-group">
                                <tr className="border-b [&>th]:h-9 [&>th]:text-start [&>th]:font-normal">
                                    <th>{t('What it does')}</th>
                                    <th>{t('When')}</th>
                                    <th>{t('Last :count runs', { count: RUNS })}</th>
                                    <th>{t('Now')}</th>
                                    <th className="text-end!">{t('This month')}</th>
                                </tr>
                            </thead>
                            <tbody>
                                {items.map((item) => (
                                    <Row key={item.uid} item={item} />
                                ))}
                            </tbody>
                        </table>
                    </>
                )}
            </div>
        </>
    );
}

function Row({ item }: { item: Item }) {
    return (
        <tr className="relative border-b last:border-0 hover:bg-muted/50 max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-y-1.5 max-md:py-3 md:[&>td]:py-2.5">
            <td className="pe-6">
                <Link href={`/loops/${item.uid}`} prefetch className="font-medium after:absolute after:inset-0">
                    {item.title}
                </Link>
                <p className="line-clamp-1 max-w-md text-[13px] text-muted-foreground">{item.prompt}</p>
            </td>
            <td className="pe-6 text-[14px] max-md:row-start-2">{describe(item.cadence)}</td>
            <td className="pe-6 max-md:hidden">
                <Strip runs={item.runs} />
            </td>
            <td className="pe-6 max-md:col-start-2 max-md:row-start-1 max-md:pe-0">
                <LoopState state={item.state} last={item.runs.at(-1)} />
            </td>
            <td className="text-end tabular-nums">{money(item.month_cost_nano)}</td>
        </tr>
    );
}

const COLORS: Record<RunStatus, string> = {
    running: 'bg-brand',
    done: 'bg-brand/35',
    same: 'bg-accent',
    failed: 'bg-destructive',
};

function Strip({ runs }: { runs: RunStatus[] }) {
    const failed = runs.filter((run) => run === 'failed').length;

    return (
        <span
            role="img"
            aria-label={t(':count runs, :failed failed', { count: runs.length, failed })}
            className="flex h-5 gap-1"
        >
            {Array.from({ length: RUNS }, (_, index) => {
                const run = runs[index - (RUNS - runs.length)];

                return <i key={index} className={cn('w-1.5 rounded-sm', run ? COLORS[run] : 'bg-accent/50')} />;
            })}
        </span>
    );
}

export function LoopState({ state, last }: { state: Loop['state']; last: RunStatus | undefined }) {
    if (state === 'stopped') {
        return (
            <Pill tone="fail">
                <TriangleAlertIcon />
                {t('Stopped')}
            </Pill>
        );
    }
    if (last === 'running') {
        return (
            <Pill tone="brand">
                <Spinner />
                {t('Working')}
            </Pill>
        );
    }
    if (state === 'paused') {
        return (
            <Pill>
                <PauseIcon />
                {t('Paused')}
            </Pill>
        );
    }

    return last ? <RunState status={last} /> : <Pill>{t('Waiting for the first run')}</Pill>;
}

export function RunState({ status }: { status: RunStatus }) {
    switch (status) {
        case 'running':
            return (
                <Pill tone="brand">
                    <Spinner />
                    {t('Working')}
                </Pill>
            );
        case 'failed':
            return (
                <Pill tone="fail">
                    <TriangleAlertIcon />
                    {t('Failed')}
                </Pill>
            );
        case 'same':
            return <Pill>{t('No changes')}</Pill>;
        case 'done':
            return (
                <Pill>
                    <CheckIcon className="text-brand" />
                    {t('Done')}
                </Pill>
            );
    }
}

function Nothing() {
    const ideas = [
        t('Every Monday at 9 collect the news about electric cars and send me the main points'),
        t('Every day look at this page and tell me if the price changes'),
        t('On the first day of the month remind me what to pay and ask for receipts'),
    ];

    return (
        <div className="mx-auto mt-[8dvh] flex max-w-lg flex-col items-center gap-3 text-center">
            <RepeatIcon className="size-8 text-muted-foreground" />
            <h2 className="text-lg font-semibold tracking-tight">{t('Let it repeat without you')}</h2>
            <p className="text-muted-foreground">
                {t('Describe a task once in your own words. The result comes to your inbox by schedule.')}
            </p>
            <ul className="mt-3 flex w-full flex-col gap-2">
                {ideas.map((idea) => (
                    <li key={idea}>
                        <Link
                            href={`/loops/new?text=${encodeURIComponent(idea)}`}
                            className="block rounded-2xl border bg-card px-4 py-3 text-start hover:bg-muted"
                        >
                            {idea}
                        </Link>
                    </li>
                ))}
            </ul>
        </div>
    );
}
