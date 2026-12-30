import { Link, usePage } from '@inertiajs/react';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { money, monthName, t } from '@/lib/i18n';
import { cn } from 'cn';

export interface Costs {
    ai_nano: number;
    machines: { nano: number; partial: boolean } | null;
}

export function ProjectCosts({ costs }: { costs: Costs }) {
    const { ai_nano, machines } = costs;
    const rows = [
        [t('AI · project keys'), money(ai_nano)],
        [t('Machines · Fly'), machines ? money(machines.nano) : '—'],
        [t('Project total'), machines ? money(ai_nano + machines.nano) : '—'],
    ];

    return (
        <section className="mb-6">
            <dl className="grid gap-3 rounded-2xl bg-muted/50 p-4 sm:grid-cols-3">
                {rows.map(([label, amount]) => (
                    <div key={label} className="flex items-center justify-between gap-2 sm:block">
                        <dt className="text-sm text-muted-foreground">{label}</dt>
                        <dd className="text-xl font-semibold tracking-tight tabular-nums">{amount}</dd>
                    </div>
                ))}
            </dl>
            <p className="mt-2 text-xs text-muted-foreground">
                {machines ? t('Fly costs are estimated before credits.') : t('Fly usage unavailable. Total unknown.')}
                {machines?.partial && ' ' + t('Fly usage is incomplete.')}
            </p>
        </section>
    );
}

export interface Report {
    month_start: number;
    lines: {
        who: string;
        model_name: string;
        kind: string;
        calls: number;
        cost_nano: number;
        estimated_nano: number;
    }[];
    days: { day: string; cost_nano: number }[];
}

interface SpendingReportProps {
    report: Report;
    limitNano?: number | null;
    who?: string;
}

const TOP_MODELS = 3;
const sum = (lines: { cost_nano: number }[]) => lines.reduce((total, line) => total + line.cost_nano, 0);

export function kindName(kind: string) {
    switch (kind) {
        case 'text':
        case 'chat':
            return t('Chat');
        case 'image':
            return t('Pictures');
        case 'video':
            return t('Video');
        case 'search':
            return t('Internet search');
        case 'speech':
        case 'transcription':
            return t('Speech');
        case 'music':
            return t('Music');
        case 'loop':
            return t('Tasks');
        case 'computer':
            return t('Computers');
        case 'trial':
            return t('Trials of models');
        default:
            return t('Other');
    }
}

function group<T>(items: T[], name: (item: T) => string): [string, T[]][] {
    return [...Map.groupBy(items, name)];
}

export const monthKey = (ms: number) => new Date(ms).toISOString().slice(0, 7);

export function MonthSwitch({ monthStart }: { monthStart: number }) {
    const path = usePage().url.split('?')[0];
    const start = new Date(monthStart);
    const shift = (by: number) => monthKey(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + by, 1));
    const arrow = 'grid size-8 place-items-center rounded-lg hover:bg-accent pointer-coarse:size-11';

    return (
        <div className="flex items-center gap-1">
            <Link href={`${path}?month=${shift(-1)}`} aria-label={t('Earlier month')} className={arrow}>
                <ChevronLeftIcon className="size-4" />
            </Link>
            <span className="min-w-28 text-center capitalize">{monthName(monthStart)}</span>
            {shift(0) < monthKey(Date.now()) ? (
                <Link href={`${path}?month=${shift(1)}`} aria-label={t('Later month')} className={arrow}>
                    <ChevronRightIcon className="size-4" />
                </Link>
            ) : (
                <span className="size-8" />
            )}
        </div>
    );
}

export function SpendingReport({ report, limitNano = null, who }: SpendingReportProps) {
    const { lines, days, month_start } = report;
    const total = sum(lines);
    const kinds = group(lines, (line) => kindName(line.kind)).sort((one, other) => sum(other[1]) - sum(one[1]));
    const models = group(lines, (line) => line.model_name).sort((one, other) => sum(other[1]) - sum(one[1]));
    const top = models.slice(0, TOP_MODELS).map(([name]) => name);
    const people = group(lines, (line) => line.who).sort((one, other) => sum(other[1]) - sum(one[1]));
    const guessed = lines.some((line) => line.estimated_nano > 0);

    return (
        <div className="grid max-w-5xl gap-x-8 gap-y-9 lg:grid-cols-[1fr_18rem]">
            <section>
                <p className="mb-5 text-[28px] font-semibold tracking-tight tabular-nums">
                    {limitNano === null
                        ? money(total)
                        : t(':spent of :limit', { spent: money(total), limit: money(limitNano) })}
                </p>
                <Days days={days} monthStart={month_start} />
            </section>
            <aside className="flex flex-col gap-8 lg:pt-1">
                <section>
                    <h2 className="mb-3 font-semibold">{t('What for')}</h2>
                    {kinds.length === 0 && <p className="text-muted-foreground">{t('Nothing spent this month.')}</p>}
                    <ul className="flex flex-col gap-3">
                        {kinds.map(([name, items]) => (
                            <li key={name}>
                                <p className="flex justify-between gap-3">
                                    <span>{name}</span>
                                    <span className="tabular-nums">{money(sum(items))}</span>
                                </p>
                                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-accent">
                                    <span
                                        className="block h-full rounded-full bg-brand"
                                        style={{ width: `${total ? (sum(items) / total) * 100 : 0}%` }}
                                    />
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
                <Forecast total={total} monthStart={month_start} limitNano={limitNano} />
            </aside>
            {lines.length > 0 && (
                <section className="min-w-0 lg:col-span-2">
                    <h2 className="mb-2 text-base font-semibold tracking-tight">
                        {who ? t('By people and models') : t('By model')}
                    </h2>
                    <Table>
                        <TableHeader>
                            <TableRow>
                                <TableHead className="ps-0">{who ?? t('Model')}</TableHead>
                                {who ? (
                                    <>
                                        {top.map((name) => (
                                            <TableHead key={name} className="text-end">
                                                {name}
                                            </TableHead>
                                        ))}
                                        {models.length > TOP_MODELS && (
                                            <TableHead className="text-end">{t('Other')}</TableHead>
                                        )}
                                    </>
                                ) : (
                                    <TableHead className="text-end">{t('Times')}</TableHead>
                                )}
                                <TableHead className="pe-0 text-end">{t('Total')}</TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody className="tabular-nums">
                            {(who ? people : models).map(([name, items]) => (
                                <TableRow key={name}>
                                    <TableCell className="ps-0 font-medium">{name}</TableCell>
                                    {who ? (
                                        <>
                                            {top.map((model) => (
                                                <TableCell key={model} className="text-end">
                                                    {money(sum(items.filter((line) => line.model_name === model)))}
                                                </TableCell>
                                            ))}
                                            {models.length > TOP_MODELS && (
                                                <TableCell className="text-end">
                                                    {money(sum(items.filter((line) => !top.includes(line.model_name))))}
                                                </TableCell>
                                            )}
                                        </>
                                    ) : (
                                        <TableCell className="text-end">
                                            {items.reduce((count, line) => count + line.calls, 0)}
                                        </TableCell>
                                    )}
                                    <TableCell className="pe-0 text-end font-semibold">{money(sum(items))}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                    {guessed && (
                        <p className="mt-3 text-muted-foreground">
                            {t('A small part of the sum is our estimate: some answers were cut short.')}
                        </p>
                    )}
                </section>
            )}
        </div>
    );
}

function Forecast({ total, monthStart, limitNano }: { total: number; monthStart: number; limitNano: number | null }) {
    const now = new Date();
    const start = new Date(monthStart);
    if (monthKey(monthStart) !== monthKey(now.getTime()) || total === 0) {
        return null;
    }
    const length = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    const passed = Math.max(1, (now.getTime() - monthStart) / 86_400_000);
    const expected = money(Math.round((total / passed) * length));

    return (
        <section>
            <h2 className="mb-2 font-semibold">{t('By the end of the month')}</h2>
            <p className="leading-relaxed text-muted-foreground">
                {limitNano === null
                    ? t('At this pace it comes to about :sum.', { sum: expected })
                    : t('At this pace it comes to about :sum of :limit.', { sum: expected, limit: money(limitNano) })}
            </p>
        </section>
    );
}

function Days({ days, monthStart }: { days: Report['days']; monthStart: number }) {
    const start = new Date(monthStart);
    const count = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    const byDay = new Map(days.map((day) => [Number(day.day.slice(8)), day.cost_nano]));
    const highest = Math.max(1, ...byDay.values());
    const today = monthKey(monthStart) === monthKey(Date.now()) ? new Date().getUTCDate() : 0;

    return (
        <figure>
            <figcaption className="sr-only">{t('By day')}</figcaption>
            <div className="flex gap-3">
                <div
                    aria-hidden
                    className="flex h-48 flex-col justify-between text-xs text-muted-foreground tabular-nums"
                >
                    <span>{money(highest)}</span>
                    <span>{money(highest / 2)}</span>
                    <span>0</span>
                </div>
                <ol className="flex h-48 flex-1 items-end gap-1 border-b bg-[linear-gradient(var(--border)_1px,transparent_1px)] bg-[size:100%_50%]">
                    {Array.from({ length: count }, (_, index) => {
                        const cost = byDay.get(index + 1) ?? 0;
                        const label = `${index + 1}: ${money(cost)}`;

                        return (
                            <li key={index} title={label} className="flex h-full flex-1 items-end">
                                <span className="sr-only">{label}</span>
                                {cost > 0 && (
                                    <span
                                        className={cn(
                                            'min-h-1 w-full rounded-t-[4px]',
                                            index + 1 === today ? 'bg-brand' : 'bg-brand/35',
                                        )}
                                        style={{ height: `${(cost / highest) * 100}%` }}
                                    />
                                )}
                            </li>
                        );
                    })}
                </ol>
            </div>
            <div aria-hidden className="mt-1.5 flex justify-between ps-12 text-xs text-muted-foreground tabular-nums">
                <span>1</span>
                <span>{Math.round(count / 2)}</span>
                <span>{count}</span>
            </div>
        </figure>
    );
}
