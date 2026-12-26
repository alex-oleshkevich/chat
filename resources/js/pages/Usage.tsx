import { Head, usePage } from '@inertiajs/react';

import { Bar, Title } from '@/components/app-layout';
import { Meter } from '@/components/meter';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { money, monthName, t } from '@/lib/i18n';

interface ModelUsage {
    model_name: string;
    provider_name: string;
    answers: number;
    cost_nano: number;
    estimated_nano: number;
}

interface UsageProps {
    models: ModelUsage[];
    days: { day: string; cost_nano: number }[];
    month_start: number;
}

export default function Usage({ models, days, month_start }: UsageProps) {
    const { sidebar } = usePage().props;
    const cost = sidebar?.month_cost_nano ?? 0;
    const limit = sidebar?.month_limit_nano ?? null;
    const guessed = models.some((model) => model.estimated_nano > 0);

    return (
        <>
            <Head title={t('Spending')} />
            <Bar>
                <Title>{t('My spending')}</Title>
                <span className="pe-2 text-muted-foreground">{monthName(month_start)}</span>
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-6">
                <div className="flex max-w-4xl flex-col gap-10">
                    <section className="flex flex-col gap-3">
                        <p className="text-[28px] font-semibold tracking-tight tabular-nums">
                            {limit === null
                                ? money(cost)
                                : t(':spent of :limit', { spent: money(cost), limit: money(limit) })}
                        </p>
                        {limit !== null && (
                            <Meter share={limit === 0 ? 1 : cost / limit} label={t('Part of the monthly limit')} />
                        )}
                        <p className="text-muted-foreground">
                            {limit === null
                                ? t('There is no limit for you. The count starts again on the first day of the month.')
                                : t('The limit starts again on the first day of the month.')}
                        </p>
                    </section>
                    {days.length > 0 && <Days days={days} monthStart={month_start} />}
                    {models.length === 0 ? (
                        <p className="text-muted-foreground">{t('Nothing spent this month.')}</p>
                    ) : (
                        <section>
                            <h2 className="mb-2 text-base font-semibold tracking-tight">{t('By model')}</h2>
                            <Table>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="ps-0">{t('Model')}</TableHead>
                                        <TableHead className="hidden sm:table-cell">{t('Provider')}</TableHead>
                                        <TableHead className="text-end">{t('Answers')}</TableHead>
                                        <TableHead className="pe-0 text-end">{t('Price')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody className="tabular-nums">
                                    {models.map((model) => (
                                        <TableRow key={`${model.provider_name}-${model.model_name}`}>
                                            <TableCell className="ps-0 font-medium whitespace-normal">
                                                {model.model_name}
                                            </TableCell>
                                            <TableCell className="hidden text-muted-foreground sm:table-cell">
                                                {model.provider_name}
                                            </TableCell>
                                            <TableCell className="text-end">{model.answers}</TableCell>
                                            <TableCell className="pe-0 text-end">
                                                {model.estimated_nano > 0 && '≈ '}
                                                {money(model.cost_nano)}
                                            </TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            {guessed && (
                                <p className="mt-3 text-muted-foreground">
                                    {t('≈ means some answers were cut short, so part of the price is our estimate.')}
                                </p>
                            )}
                        </section>
                    )}
                </div>
            </div>
        </>
    );
}

function Days({ days, monthStart }: { days: UsageProps['days']; monthStart: number }) {
    const start = new Date(monthStart);
    const count = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    const byDay = new Map(days.map((day) => [Number(day.day.slice(8)), day.cost_nano]));
    const highest = Math.max(...byDay.values());

    return (
        <section>
            <h2 className="mb-3 text-base font-semibold tracking-tight">{t('By day')}</h2>
            <ol className="flex h-36 items-end gap-1 border-b">
                {Array.from({ length: count }, (_, index) => {
                    const cost = byDay.get(index + 1) ?? 0;
                    const label = `${index + 1}: ${money(cost)}`;

                    return (
                        <li key={index} title={label} className="flex h-full flex-1 items-end">
                            <span className="sr-only">{label}</span>
                            {cost > 0 && (
                                <span
                                    className="min-h-1 w-full rounded-t-[4px] bg-brand"
                                    style={{ height: `${(cost / highest) * 100}%` }}
                                />
                            )}
                        </li>
                    );
                })}
            </ol>
            <div aria-hidden className="mt-1.5 flex justify-between text-xs text-muted-foreground tabular-nums">
                <span>1</span>
                <span>{t('up to :price a day', { price: money(highest) })}</span>
                <span>{count}</span>
            </div>
        </section>
    );
}
