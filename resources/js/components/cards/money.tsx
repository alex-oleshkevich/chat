import { ArrowUpDownIcon, ChevronDownIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { Segments } from '@/components/segments';
import { Input } from '@/components/ui/input';
import { locale, t, tn } from '@/lib/i18n';
import { convert, UNITS, unitNames } from '@/lib/units';

import { cash, Head, num, Shell, Slide, Stepper } from './parts';
import { Legend, Plot } from './plot';
import type { Cards } from './types';

/** What is still owed after every year. */
function owed(amount: number, monthly: number, rate: number, years: number) {
    const left = [amount];
    for (let year = 1; year <= Math.ceil(years); year++) {
        let rest = left[year - 1];
        for (let month = 0; month < 12; month++) {
            rest = Math.max(0, rest * (1 + rate) - monthly);
        }
        left.push(year >= years ? 0 : rest);
    }

    return left;
}

function roundStep(value: number) {
    return 10 ** Math.max(0, Math.floor(Math.log10(value)) - 1);
}

export function Loan({ title, currency, ...given }: Cards['loan']) {
    const [amount, setAmount] = useState(given.amount);
    const [rate, setRate] = useState(given.rate);
    const [years, setYears] = useState(given.years);
    const months = Math.round(years * 12);
    const monthRate = rate / 1200;
    const monthly = monthRate === 0 ? amount / months : (amount * monthRate) / (1 - (1 + monthRate) ** -months);
    const interest = monthly * months - amount;
    const step = roundStep(given.amount);
    const left = owed(amount, monthly, monthRate, years);

    return (
        <Shell>
            <Head title={title} />
            <div className="px-5">
                <p className="text-[13px] text-muted-foreground">{t('Every month')}</p>
                <p aria-live="polite" className="text-4xl font-semibold tracking-tight tabular-nums">
                    {cash(monthly, currency, monthly >= 1000 ? 0 : 2)}
                </p>
                <div aria-hidden className="mt-4 flex h-3 gap-0.5">
                    <i
                        className="rounded-s-[4px] bg-[var(--series-1)] transition-[flex-grow]"
                        style={{ flexGrow: amount }}
                    />
                    <i
                        className="rounded-e-[4px] bg-[var(--series-2)] transition-[flex-grow]"
                        style={{ flexGrow: interest }}
                    />
                </div>
                <div className="mt-2">
                    <Legend
                        names={[
                            t('The loan: :sum', { sum: cash(amount, currency, 0) }),
                            t('Interest: :sum', { sum: cash(interest, currency, 0) }),
                        ]}
                    />
                </div>
            </div>
            <div className="grid gap-4 px-5 py-5">
                <Slide
                    label={t('Amount')}
                    shown={cash(amount, currency, 0)}
                    value={amount}
                    min={step}
                    max={Math.ceil((given.amount * 2.5) / step) * step}
                    step={step}
                    onChange={setAmount}
                />
                <div className="grid gap-4 @md:grid-cols-2 @md:gap-6">
                    <Slide
                        label={t('Rate a year')}
                        shown={`${num(rate, 2)}%`}
                        value={rate}
                        min={0}
                        max={Math.max(20, Math.ceil(given.rate * 1.5))}
                        step={0.1}
                        onChange={setRate}
                    />
                    <Slide
                        label={t('Term')}
                        shown={
                            years < 2
                                ? tn(months, ':count month', ':count months')
                                : tn(years, ':count year', ':count years')
                        }
                        value={years}
                        min={given.years < 5 ? 0.5 : 1}
                        max={Math.max(10, Math.min(50, Math.ceil(given.years * 1.6)))}
                        step={given.years < 5 ? 0.5 : 1}
                        onChange={setYears}
                    />
                </div>
            </div>
            <div className="border-t px-5 pt-4 pb-4">
                <h3 className="mb-4 text-[13px] text-muted-foreground">{t('Still to pay by the end of a year')}</h3>
                <Plot
                    label={t('Still to pay by the end of a year')}
                    look="area"
                    labels={left.map((_, year) => tn(year, ':count year', ':count years'))}
                    series={[{ name: t('Still to pay'), values: left }]}
                    format={(value) =>
                        value.toLocaleString(locale(), { notation: 'compact', maximumFractionDigits: 1 })
                    }
                />
            </div>
        </Shell>
    );
}

export function Split({ title, currency, ...given }: Cards['split']) {
    const [total, setTotal] = useState(String(given.total));
    const [people, setPeople] = useState(Math.round(given.people));
    const [tip, setTip] = useState(String(given.tip));
    const sum = (Number(total.replace(',', '.')) || 0) * (1 + Number(tip) / 100);
    const tips = [...new Set([0, 10, 15, given.tip])].sort((a, b) => a - b);

    return (
        <Shell>
            <Head title={title} />
            <div className="grid gap-5 px-5 pb-5 @md:grid-cols-2">
                <div className="flex flex-col gap-4">
                    <label>
                        <span className="mb-1.5 block text-[13px] text-muted-foreground">
                            {t('The bill, :currency', { currency })}
                        </span>
                        <Input
                            inputMode="decimal"
                            className="text-lg font-medium tabular-nums md:text-lg"
                            value={total}
                            onChange={(event) => setTotal(event.target.value.replace(/[^\d.,]/g, '').slice(0, 12))}
                        />
                    </label>
                    <div>
                        <p className="mb-1.5 text-[13px] text-muted-foreground">{t('Tip')}</p>
                        <Segments
                            label={t('Tip')}
                            value={tip}
                            // Whole numbers go first in an object, which is the order needed here.
                            options={Object.fromEntries(tips.map((one) => [String(one), `${num(one, 1)}%`]))}
                            onChange={setTip}
                        />
                    </div>
                    <div className="flex items-center justify-between">
                        <span className="text-[13px] text-muted-foreground">{t('People')}</span>
                        <Stepper label={t('People')} value={people} onChange={setPeople} />
                    </div>
                </div>
                <div className="flex flex-col justify-center rounded-xl bg-muted p-5">
                    <p className="text-[13px] text-muted-foreground">{t('From each')}</p>
                    <p aria-live="polite" className="text-4xl font-semibold tracking-tight tabular-nums">
                        {cash(sum / people, currency)}
                    </p>
                    <p className="mt-2 text-muted-foreground tabular-nums">
                        {t(':sum together', { sum: cash(sum, currency) })}
                    </p>
                </div>
            </div>
        </Shell>
    );
}

export function Units({ quantity, ...given }: Cards['units']) {
    const [amount, setAmount] = useState(String(given.amount));
    const [from, setFrom] = useState(given.from);
    const [to, setTo] = useState(given.to);
    const id = useId();
    const names = unitNames();
    const units = Object.keys(UNITS[quantity]);
    const value = Number(amount.replace(',', '.')) || 0;
    const result = (unit: string) =>
        convert(quantity, value, from, unit).toLocaleString(locale(), { maximumSignificantDigits: 6 });

    const pick = (label: string, chosen: string, onChange: (unit: string) => void) => (
        <span className="relative mt-2 block">
            <select
                aria-label={label}
                value={chosen}
                className="h-9 w-full appearance-none truncate rounded-lg bg-accent ps-3 pe-8 pointer-coarse:h-11"
                onChange={(event) => onChange(event.target.value)}
            >
                {units.map((unit) => (
                    <option key={unit} value={unit}>
                        {names[unit]}
                    </option>
                ))}
            </select>
            <ChevronDownIcon
                aria-hidden
                className="pointer-events-none absolute end-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
        </span>
    );

    return (
        <Shell>
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-start gap-2.5 p-5">
                <div>
                    <Input
                        inputMode="decimal"
                        aria-label={t('Amount')}
                        className="h-12 text-xl font-semibold tabular-nums md:text-xl"
                        value={amount}
                        onChange={(event) => setAmount(event.target.value.replace(/[^\d.,-]/g, '').slice(0, 14))}
                    />
                    {pick(t('From'), from, setFrom)}
                </div>
                <IconButton
                    label={t('Swap')}
                    className="mt-2"
                    onClick={() => {
                        setFrom(to);
                        setTo(from);
                    }}
                >
                    <ArrowUpDownIcon className="rotate-90" />
                </IconButton>
                <div>
                    <output
                        id={id}
                        className="flex h-12 items-center overflow-hidden rounded-lg bg-brand-soft px-3 text-xl font-semibold tabular-nums"
                    >
                        {result(to)}
                    </output>
                    {pick(t('To'), to, setTo)}
                </div>
            </div>
            {units.length > 2 && (
                <dl className="grid gap-x-8 border-t @sm:grid-cols-2 px-5 py-3">
                    {units
                        .filter((unit) => unit !== from && unit !== to)
                        .map((unit) => (
                            <div key={unit} className="flex flex-wrap justify-between gap-x-2 py-1">
                                <dt className="text-muted-foreground">{names[unit]}</dt>
                                <dd className="tabular-nums">{result(unit)}</dd>
                            </div>
                        ))}
                </dl>
            )}
        </Shell>
    );
}
