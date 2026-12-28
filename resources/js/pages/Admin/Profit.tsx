import { Head, Link, usePage } from '@inertiajs/react';

import { AdminHead } from '@/components/admin-layout';
import { MonthSwitch } from '@/components/spending-report';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { count, money, monthName, t, tn } from '@/lib/i18n';

interface Line {
    plan_id: number | null;
    name: string;
    people: number;
    received_nano: number;
    fee_nano: number;
    models_nano: number;
}

interface ProfitProps {
    profit: {
        month_start: number;
        lines: Line[];
        days: { day: string; received_nano: number; models_nano: number }[];
        close: { id: number; name: string; plan: string; percent: number }[];
    };
}

const kept = (line: Pick<Line, 'received_nano' | 'fee_nano' | 'models_nano'>) =>
    line.received_nano - line.fee_nano - line.models_nano;
const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)} %` : '');

export default function Profit({ profit }: ProfitProps) {
    const { own_keys_open } = usePage().props;
    const { lines, days, close, month_start } = profit;
    const total = lines.reduce(
        (sum, line) => ({
            people: sum.people + (line.plan_id === null ? 0 : line.people),
            received_nano: sum.received_nano + line.received_nano,
            fee_nano: sum.fee_nano + line.fee_nano,
            models_nano: sum.models_nano + line.models_nano,
        }),
        { people: 0, received_nano: 0, fee_nano: 0, models_nano: 0 },
    );
    const figures = [
        [t('We keep'), kept(total), share(kept(total), total.received_nano) || t('no payments yet')],
        [t('Received'), total.received_nano, tn(total.people, ':count subscription', ':count subscriptions')],
        [t('Models'), total.models_nano, t('with the fee of the provider and trials')],
        [t('Fee of Paddle'), total.fee_nano, t('taken from every payment')],
    ] as const;

    return (
        <>
            <Head title={t('Profit')} />
            <AdminHead title={t('Profit')}>
                <MonthSwitch monthStart={month_start} />
            </AdminHead>
            <dl className="grid grid-cols-2 gap-6 lg:grid-cols-4">
                {figures.map(([name, nano, about]) => (
                    <div key={name}>
                        <dt className="text-muted-foreground">{name}</dt>
                        <dd className="text-3xl font-semibold tracking-tight tabular-nums">{money(nano)}</dd>
                        <dd className="text-[13px] text-muted-foreground">{about}</dd>
                    </div>
                ))}
            </dl>
            <Days days={days} monthStart={month_start} />
            <Table className="mt-10">
                <TableHeader>
                    <TableRow>
                        <TableHead className="ps-0">{t('Plan')}</TableHead>
                        <TableHead className="text-end">{t('People')}</TableHead>
                        <TableHead className="text-end">{t('Received')}</TableHead>
                        <TableHead className="text-end">{t('Fee')}</TableHead>
                        <TableHead className="text-end">{t('Models')}</TableHead>
                        <TableHead className="text-end">{t('We keep')}</TableHead>
                        <TableHead className="pe-0 text-end">{t('Share')}</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody className="tabular-nums">
                    {lines.map((line) => (
                        <TableRow key={line.plan_id ?? 'trial'}>
                            <TableCell className="ps-0 font-medium">
                                {line.plan_id === null ? t('Trial') : line.name}
                            </TableCell>
                            <TableCell className="text-end">{count(line.people)}</TableCell>
                            <TableCell className="text-end">{money(line.received_nano)}</TableCell>
                            <TableCell className="text-end">{money(line.fee_nano)}</TableCell>
                            <TableCell className="text-end">{money(line.models_nano)}</TableCell>
                            <TableCell className="text-end font-semibold">{money(kept(line))}</TableCell>
                            <TableCell className="pe-0 text-end">{share(kept(line), line.received_nano)}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
            {close.length > 0 && (
                <section className="mt-10">
                    <h2 className="text-base font-semibold tracking-tight">
                        {t('More than 80 % of the plan is used')}
                    </h2>
                    <p className="mb-2 text-muted-foreground">
                        {own_keys_open
                            ? t('Such people usually move to a larger plan or add their own key.')
                            : t('Such people usually move to a larger plan.')}
                    </p>
                    <ul className="divide-y">
                        {close.map((person) => (
                            <li key={person.id} className="flex justify-between gap-4 py-2.5">
                                <Link href={`/admin/accounts/${person.id}`} className="font-medium hover:underline">
                                    {person.name}
                                </Link>
                                <span className="text-muted-foreground tabular-nums">
                                    {person.plan}, {person.percent} %
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </>
    );
}

function Days({ days, monthStart }: { days: ProfitProps['profit']['days']; monthStart: number }) {
    const start = new Date(monthStart);
    const length = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    const byDay = new Map(days.map((day) => [Number(day.day.slice(8)), day]));
    const highest = Math.max(1, ...days.flatMap((day) => [day.received_nano, day.models_nano]));

    return (
        <figure className="mt-10">
            <figcaption className="mb-4 flex gap-5 text-[13px] text-muted-foreground">
                <span className="flex items-center gap-1.5">
                    <span aria-hidden className="size-2.5 rounded-xs bg-brand" />
                    {t('Received in a day')}
                </span>
                <span className="flex items-center gap-1.5">
                    <span aria-hidden className="size-2.5 rounded-xs bg-muted-foreground/50" />
                    {t('Went to models')}
                </span>
            </figcaption>
            <div className="flex gap-3">
                <div
                    aria-hidden
                    className="flex h-44 flex-col justify-between text-xs text-muted-foreground tabular-nums"
                >
                    <span>{money(highest)}</span>
                    <span>0</span>
                </div>
                <ol className="flex h-44 min-w-0 flex-1 items-end gap-1 border-b">
                    {Array.from({ length }, (_, index) => {
                        const { received_nano = 0, models_nano = 0 } = byDay.get(index + 1) ?? {};
                        const label = t(':day: received :received, models :models', {
                            day: index + 1,
                            received: money(received_nano),
                            models: money(models_nano),
                        });

                        return (
                            <li key={index} title={label} className="flex h-full flex-1 items-end gap-px">
                                <span className="sr-only">{label}</span>
                                <span
                                    className="flex-1 rounded-t-[3px] bg-brand"
                                    style={{ height: `${(received_nano / highest) * 100}%` }}
                                />
                                <span
                                    className="flex-1 rounded-t-[3px] bg-muted-foreground/50"
                                    style={{ height: `${(models_nano / highest) * 100}%` }}
                                />
                            </li>
                        );
                    })}
                </ol>
            </div>
            <div aria-hidden className="mt-1.5 flex justify-between ps-12 text-xs text-muted-foreground">
                <span>{monthName(monthStart)}</span>
                <span>{length}</span>
            </div>
        </figure>
    );
}
