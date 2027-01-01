import { Head, Link, useForm, usePage } from '@inertiajs/react';
import { PlusIcon, XIcon } from 'lucide-react';

import { AdminHead } from '@/components/admin-layout';
import { kindName, MonthSwitch, monthKey } from '@/components/spending-report';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { count, money, monthName, t, tn } from '@/lib/i18n';
import { cn } from 'cn';

interface Line {
    plan_id: number | null;
    name: string;
    people: number;
    received_nano: number;
    fee_nano: number;
    work_nano: number;
}

interface Bill {
    name: string;
    cents: number;
}

interface Work {
    kind: string;
    quantity: number;
    nano: number;
}

interface ProfitProps {
    profit: {
        month_start: number;
        lines: Line[];
        works: Work[];
        bills: Bill[];
        days: { day: string; received_nano: number; work_nano: number }[];
        close: { id: number; name: string; plan: string; percent: number }[];
    };
}

const CENT = 1e7;
const kept = (line: Pick<Line, 'received_nano' | 'fee_nano' | 'work_nano'>) =>
    line.received_nano - line.fee_nano - line.work_nano;
const share = (part: number, whole: number) => (whole > 0 ? `${Math.round((part / whole) * 100)} %` : '');

export default function Profit({ profit }: ProfitProps) {
    const { own_keys_open } = usePage().props;
    const { lines, works, bills, days, close, month_start } = profit;
    const total = lines.reduce(
        (sum, line) => ({
            people: sum.people + (line.plan_id === null ? 0 : line.people),
            received_nano: sum.received_nano + line.received_nano,
            fee_nano: sum.fee_nano + line.fee_nano,
            work_nano: sum.work_nano + line.work_nano,
        }),
        { people: 0, received_nano: 0, fee_nano: 0, work_nano: 0 },
    );
    const billed = bills.reduce((sum, bill) => sum + bill.cents, 0) * CENT;
    const left = kept(total) - billed;
    const figures = [
        [t('We keep'), left, share(left, total.received_nano) || t('no payments yet')],
        [t('Received'), total.received_nano, tn(total.people, ':count subscription', ':count subscriptions')],
        [t('Spent'), total.fee_nano + total.work_nano + billed, t('with trials and gifts')],
    ] as const;

    return (
        <>
            <Head title={t('Profit')} />
            <AdminHead title={t('Profit')}>
                <MonthSwitch monthStart={month_start} />
            </AdminHead>
            <dl className="grid grid-cols-2 gap-6 lg:grid-cols-3">
                {figures.map(([name, nano, about]) => (
                    <div key={name}>
                        <dt className="text-muted-foreground">{name}</dt>
                        <dd
                            className={cn(
                                'text-3xl font-semibold tracking-tight tabular-nums',
                                nano < 0 && 'text-destructive',
                            )}
                        >
                            {money(nano)}
                        </dd>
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
                        <TableHead className="text-end">{t('Spent')}</TableHead>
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
                            <TableCell className="text-end">{money(line.work_nano)}</TableCell>
                            <TableCell className="text-end font-semibold">{money(kept(line))}</TableCell>
                            <TableCell className="pe-0 text-end">{share(kept(line), line.received_nano)}</TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
            <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-2">
                <section>
                    <h2 className="mb-2 text-base font-semibold tracking-tight">{t('What for')}</h2>
                    {works.length === 0 && total.fee_nano === 0 && (
                        <p className="text-muted-foreground">{t('Nothing spent this month.')}</p>
                    )}
                    <ul className="divide-y tabular-nums">
                        {works.map((work) => (
                            <Cost key={work.kind} name={workName(work.kind)} about={amount(work)} nano={work.nano} />
                        ))}
                        {total.fee_nano !== 0 && <Cost name={t('Fee of the payment service')} nano={total.fee_nano} />}
                    </ul>
                </section>
                <Bills key={month_start} bills={bills} monthStart={month_start} />
            </div>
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
                            <li
                                key={person.id}
                                className="flex justify-between gap-4 py-2.5 pointer-coarse:items-center"
                            >
                                <Link
                                    href={`/admin/accounts/${person.id}`}
                                    className="font-medium hover:underline pointer-coarse:min-w-10 pointer-coarse:leading-10"
                                >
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

function workName(kind: string) {
    switch (kind) {
        case 'transcription':
            return t('Speech to text');
        case 'speech':
            return t('Reading aloud');
        case 'embedding':
            return t('Search by meaning');
        default:
            return kindName(kind);
    }
}

function amount({ kind, quantity }: Work) {
    if (quantity === 0) {
        return '';
    }
    switch (kind) {
        case 'text':
        case 'loop':
            return tn(quantity, ':count token', ':count tokens');
        case 'video':
        case 'computer':
            return tn(quantity, ':count second', ':count seconds');
        case 'transcription':
            return tn(quantity, ':count minute', ':count minutes');
        case 'speech':
            return tn(quantity, ':count letter', ':count letters');
        default:
            return count(quantity);
    }
}

function Cost({ name, about, nano }: { name: string; about?: string; nano: number }) {
    return (
        <li className="flex min-h-12 items-center gap-4">
            <span className="flex-1">{name}</span>
            <span className="text-muted-foreground">{about}</span>
            <span className="w-20 text-end">{money(nano)}</span>
        </li>
    );
}

function Bills({ bills, monthStart }: { bills: Bill[]; monthStart: number }) {
    const form = useForm({ month: monthKey(monthStart), bills });
    const change = (at: number, patch: Partial<Bill>) =>
        form.setData(
            'bills',
            form.data.bills.map((bill, index) => (index === at ? { ...bill, ...patch } : bill)),
        );

    return (
        <form
            onSubmit={(event) => {
                event.preventDefault();
                form.put('/admin/profit/bills', { preserveScroll: true, onSuccess: () => form.setDefaults() });
            }}
        >
            <h2 className="mb-2 text-base font-semibold tracking-tight">{t('Monthly bills, $')}</h2>
            <ul className="divide-y">
                {form.data.bills.map((bill, index) => (
                    <li key={index} className="flex min-h-14 items-center gap-2">
                        <Input
                            aria-label={t('Name')}
                            placeholder={t('Hosting')}
                            required
                            maxLength={60}
                            value={bill.name}
                            onChange={(event) => change(index, { name: event.target.value })}
                        />
                        <Input
                            type="number"
                            min={0}
                            max={1_000_000}
                            step="0.01"
                            required
                            aria-label={t('How much, $')}
                            value={Number.isNaN(bill.cents) ? '' : bill.cents / 100}
                            onChange={(event) => change(index, { cents: Math.round(event.target.valueAsNumber * 100) })}
                            className="w-28 text-end tabular-nums"
                        />
                        <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t('Delete')}
                            onClick={() =>
                                form.setData(
                                    'bills',
                                    form.data.bills.filter((_, at) => at !== index),
                                )
                            }
                        >
                            <XIcon />
                        </Button>
                    </li>
                ))}
            </ul>
            {Object.values(form.errors).length > 0 && (
                <p role="alert" className="mt-2 text-destructive">
                    {Object.values(form.errors).join(' ')}
                </p>
            )}
            <div className="mt-3 flex gap-2">
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => form.setData('bills', [...form.data.bills, { name: '', cents: 0 }])}
                >
                    <PlusIcon />
                    {t('Add')}
                </Button>
                {form.isDirty && (
                    <Button type="submit" size="sm" disabled={form.processing}>
                        {t('Save')}
                    </Button>
                )}
            </div>
        </form>
    );
}

function Days({ days, monthStart }: { days: ProfitProps['profit']['days']; monthStart: number }) {
    const start = new Date(monthStart);
    const length = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    const byDay = new Map(days.map((day) => [Number(day.day.slice(8)), day]));
    const highest = Math.max(1, ...days.flatMap((day) => [day.received_nano, day.work_nano]));

    return (
        <figure className="mt-10">
            <figcaption className="mb-4 flex gap-5 text-[13px] text-muted-foreground">
                <span className="flex items-center gap-1.5">
                    <span aria-hidden className="size-2.5 rounded-xs bg-brand" />
                    {t('Received in a day')}
                </span>
                <span className="flex items-center gap-1.5">
                    <span aria-hidden className="size-2.5 rounded-xs bg-muted-foreground/50" />
                    {t('Spent')}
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
                        const { received_nano = 0, work_nano = 0 } = byDay.get(index + 1) ?? {};
                        const label = t(':day: received :received, spent :spent', {
                            day: index + 1,
                            received: money(received_nano),
                            spent: money(work_nano),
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
                                    style={{ height: `${(work_nano / highest) * 100}%` }}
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
