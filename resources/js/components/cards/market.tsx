import { ArrowDownRightIcon, ArrowUpDownIcon, ArrowUpRightIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { Segments } from '@/components/segments';
import { Input } from '@/components/ui/input';
import { locale, t } from '@/lib/i18n';
import { cn } from 'cn';

import { cash, num, Shell } from './parts';
import { Plot } from './plot';
import type { Cards, Rate } from './types';

type Period = '7' | '31' | '92' | '366';

const dayName = (date: string, withYear = true) =>
    new Date(`${date}T12:00`).toLocaleDateString(locale(), {
        day: 'numeric',
        month: 'short',
        year: withYear ? 'numeric' : undefined,
    });

const precise = (value: number) =>
    value.toLocaleString(locale(), { maximumSignificantDigits: value >= 1000 ? 7 : 5, minimumFractionDigits: 2 });

function History({ history, format }: { history: Rate[]; format: (value: number) => string }) {
    const [period, setPeriod] = useState<Period>('92');
    const shown = history.slice(-Number(period));
    const change = (shown[shown.length - 1].rate / shown[0].rate - 1) * 100;
    const Arrow = change < 0 ? ArrowDownRightIcon : ArrowUpRightIcon;

    return (
        <div className="px-5 pb-4">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                <Segments
                    label={t('Period')}
                    value={period}
                    options={{ '7': t('Week'), '31': t('Month'), '92': t('3 months'), '366': t('Year') }}
                    onChange={setPeriod}
                />
                <span
                    className={cn(
                        'flex items-center gap-1 font-medium tabular-nums',
                        change < 0 ? 'text-destructive' : 'text-good',
                    )}
                >
                    <Arrow className="size-4" aria-hidden />
                    {`${change < 0 ? '−' : '+'}${num(Math.abs(change), 2)}%`}
                </span>
            </div>
            <Plot
                label={t('How it changed')}
                look="line"
                labels={shown.map((day) => dayName(day.date, false))}
                series={[{ name: t('Rate'), values: shown.map((day) => day.rate) }]}
                format={format}
            />
        </div>
    );
}

export function Rates({ base, quote, amount, history }: Cards['rates']) {
    const [turned, setTurned] = useState(false);
    const [given, setGiven] = useState(String(amount));
    const id = useId();
    const [from, to] = turned ? [quote, base] : [base, quote];
    const days = turned ? history.map((day) => ({ ...day, rate: 1 / day.rate })) : history;
    const last = days[days.length - 1];
    const names = new Intl.DisplayNames(locale(), { type: 'currency' });
    const sum = Number(given.replace(',', '.')) || 0;

    return (
        <Shell>
            <div className="px-5 pt-4.5 pb-5">
                <h2 className="text-[13px] font-normal text-muted-foreground">
                    {t(':from to :to', { from: names.of(from) ?? from, to: names.of(to) ?? to })}
                </h2>
                <p className="mt-0.5 text-3xl font-semibold tracking-tight tabular-nums">
                    {`1 ${from} = ${precise(last.rate)} ${to}`}
                </p>
                <div className="mt-4 flex items-end gap-2">
                    <label className="min-w-0 flex-1">
                        <span className="mb-1.5 block text-[13px] text-muted-foreground">{from}</span>
                        <Input
                            inputMode="decimal"
                            className="text-lg font-medium tabular-nums md:text-lg"
                            value={given}
                            onChange={(event) => setGiven(event.target.value.replace(/[^\d.,]/g, '').slice(0, 14))}
                        />
                    </label>
                    <IconButton
                        label={t('Swap')}
                        variant="secondary"
                        size="icon"
                        className="mb-0.5"
                        onClick={() => setTurned(!turned)}
                    >
                        <ArrowUpDownIcon className="rotate-90" />
                    </IconButton>
                    <div className="min-w-0 flex-1">
                        <label htmlFor={id} className="mb-1.5 block text-[13px] text-muted-foreground">
                            {to}
                        </label>
                        <output
                            id={id}
                            className="flex h-10 items-center truncate rounded-lg bg-muted px-3 text-lg font-medium tabular-nums"
                        >
                            {num(sum * last.rate, 2)}
                        </output>
                    </div>
                </div>
            </div>
            <History history={days} format={precise} />
            <p className="px-5 pb-3.5 text-xs text-muted-foreground">
                {t('Rates of central banks on :date', { date: dayName(last.date) })}
            </p>
        </Shell>
    );
}

export function Crypto({ coin, currency, history }: Cards['crypto']) {
    const last = history[history.length - 1];
    const dayAgo = history[history.length - 2] ?? last;
    const change = (last.rate / dayAgo.rate - 1) * 100;
    const year = history.map((day) => day.rate);
    const money = (value: number) => cash(value, currency, value >= 1000 ? 0 : value >= 1 ? 2 : 5);

    return (
        <Shell>
            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-5 pt-4.5 pb-5">
                <div>
                    <h2 className="text-[13px] font-normal text-muted-foreground">{t(':coin price', { coin })}</h2>
                    <p className="mt-0.5 text-3xl font-semibold tracking-tight tabular-nums">{money(last.rate)}</p>
                    <p className="text-muted-foreground">
                        {t(':change% since yesterday', {
                            change: `${change < 0 ? '−' : '+'}${num(Math.abs(change), 2)}`,
                        })}
                    </p>
                </div>
                <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 tabular-nums">
                    <dt className="text-muted-foreground">{t('Highest in a year')}</dt>
                    <dd className="text-end">{money(Math.max(...year))}</dd>
                    <dt className="text-muted-foreground">{t('Lowest in a year')}</dt>
                    <dd className="text-end">{money(Math.min(...year))}</dd>
                </dl>
            </div>
            <History history={history} format={money} />
            <p className="px-5 pb-3.5 text-xs text-muted-foreground">
                {t('Kraken, :date', { date: dayName(last.date) })}
            </p>
        </Shell>
    );
}
