import {
    ArrowDownRightIcon,
    ArrowUpRightIcon,
    ChartColumnIcon,
    ChartLineIcon,
    ChartPieIcon,
    CheckIcon,
    MinusIcon,
    Table2Icon,
} from 'lucide-react';
import { useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { Pill } from '@/components/pill';
import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { locale, t } from '@/lib/i18n';
import { cn } from 'cn';

import { cash, Head, num, Ring, Shell, Slide, Stars } from './parts';
import { Legend, Plot, seriesColor, Spark } from './plot';
import type { Cards, Look } from './types';

const LOOKS = { line: ChartLineIcon, area: ChartLineIcon, bar: ChartColumnIcon, donut: ChartPieIcon };

export function Chart({ title, look: given, labels, series, unit, note }: Cards['chart']) {
    const [look, setLook] = useState<Look | 'table'>(given);
    const [hidden, setHidden] = useState<number[]>([]);
    const shown = series.map((_, index) => index).filter((index) => !hidden.includes(index));
    const values = series.flatMap((line) => line.values);
    const compact = Math.max(...values.map(Math.abs)) >= 100_000;
    const short = (value: number) =>
        value.toLocaleString(locale(), {
            maximumFractionDigits: compact ? 1 : 2,
            notation: compact ? 'compact' : 'standard',
        });
    const format = (value: number) => `${short(value)}${unit ? (unit === '%' ? '%' : ` ${unit}`) : ''}`;
    const parts = series.length === 1 && labels.length <= 6 && values.every((value) => value >= 0);
    const looks: Look[] = [given === 'area' ? 'area' : 'line', 'bar', ...(parts ? (['donut'] as const) : [])];
    const names = { line: t('Line'), area: t('Line'), bar: t('Columns'), donut: t('Shares') };

    function toggle(index: number) {
        const next = hidden.includes(index) ? hidden.filter((one) => one !== index) : [...hidden, index];
        setHidden(next.length === series.length ? [] : next);
    }

    return (
        <Shell>
            <Head title={title} note={note ?? (unit && unit.length > 2 ? unit : undefined)}>
                <div role="group" aria-label={t('How to show it')} className="flex rounded-xl bg-accent p-0.5">
                    {looks.map((one) => {
                        const Icon = LOOKS[one];

                        return (
                            <IconButton
                                key={one}
                                label={names[one]}
                                aria-pressed={look === one}
                                className="aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-lift"
                                onClick={() => setLook(one)}
                            >
                                <Icon />
                            </IconButton>
                        );
                    })}
                    <IconButton
                        label={t('Table')}
                        aria-pressed={look === 'table'}
                        className="aria-pressed:bg-card aria-pressed:text-foreground aria-pressed:shadow-lift"
                        onClick={() => setLook('table')}
                    >
                        <Table2Icon />
                    </IconButton>
                </div>
            </Head>
            <div className="px-5 pt-3 pb-5">
                {look === 'table' ? (
                    <div className="max-h-80 overflow-auto" tabIndex={0}>
                        <table className="w-full tabular-nums">
                            <thead>
                                <tr className="border-b text-start text-[13px] text-muted-foreground">
                                    <td />
                                    {series.map((line, index) => (
                                        <th key={index} scope="col" className="py-2 ps-4 text-end font-normal">
                                            {line.name}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {labels.map((label, row) => (
                                    <tr key={row} className="border-b last:border-0">
                                        <th scope="row" className="py-2 text-start font-normal">
                                            {label}
                                        </th>
                                        {series.map((line, index) => (
                                            <td key={index} className="py-2 ps-4 text-end">
                                                {format(line.values[row])}
                                            </td>
                                        ))}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                ) : look === 'donut' ? (
                    <Donut labels={labels} values={series[0].values} format={format} />
                ) : (
                    <>
                        <Plot
                            label={title}
                            labels={labels}
                            series={shown.map((index) => series[index])}
                            colors={shown}
                            look={look}
                            format={format}
                            formatTick={unit && unit.length > 2 ? short : format}
                        />
                        {series.length > 1 && (
                            <div className="mt-3">
                                <Legend names={series.map((line) => line.name)} hidden={hidden} onToggle={toggle} />
                            </div>
                        )}
                    </>
                )}
            </div>
        </Shell>
    );
}

interface DonutProps {
    labels: string[];
    values: number[];
    format: (value: number) => string;
}

function Donut({ labels, values, format }: DonutProps) {
    const [active, setActive] = useState<number>();
    const total = values.reduce((sum, value) => sum + value, 0);
    const share = (value: number) => (total ? value / total : 0);

    return (
        <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
            <Ring
                size={168}
                thickness={20}
                active={active}
                parts={values.map((value, index) => ({ share: share(value), color: seriesColor(index) }))}
            >
                <span className="text-xl font-semibold tracking-tight tabular-nums">
                    {format(active === undefined ? total : values[active])}
                </span>
                <span className="max-w-28 truncate text-[13px] text-muted-foreground">
                    {active === undefined ? t('Total') : labels[active]}
                </span>
            </Ring>
            <ul className="min-w-44 flex-1">
                {labels.map((label, index) => (
                    <li key={index}>
                        <button
                            type="button"
                            aria-pressed={active === index}
                            className="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2 text-start hover:bg-muted aria-pressed:bg-accent pointer-coarse:min-h-11"
                            onClick={() => setActive(active === index ? undefined : index)}
                        >
                            <i className="size-2.5 shrink-0 rounded-full" style={{ background: seriesColor(index) }} />
                            <span className="min-w-0 flex-1">{label}</span>
                            <span className="tabular-nums">{format(values[index])}</span>
                            <span className="w-10 text-end text-muted-foreground tabular-nums">
                                {num(share(values[index]) * 100, 0)}%
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
}

export function Numbers({ title, items }: Cards['numbers']) {
    return (
        <Shell>
            <Head title={title} />
            <dl className="grid grid-cols-2 gap-px border-t bg-border @lg:grid-cols-3">
                {items.map((item, index) => {
                    const down = (item.change ?? 0) < 0;
                    const good = item.change === 0 ? undefined : down === item.less_is_better;
                    const Arrow = down ? ArrowDownRightIcon : ArrowUpRightIcon;

                    return (
                        <div
                            key={index}
                            className="flex flex-col bg-card px-5 py-4 last:odd:col-span-2 @lg:last:odd:col-span-1"
                        >
                            <dt className="text-[13px] text-muted-foreground">{item.label}</dt>
                            <dd className="mt-0.5 text-2xl font-semibold tracking-tight wrap-anywhere">{item.value}</dd>
                            {item.change !== null && (
                                <dd
                                    className={cn(
                                        'flex items-center gap-1 text-[13px] font-medium tabular-nums',
                                        good === undefined
                                            ? 'text-muted-foreground'
                                            : good
                                              ? 'text-good'
                                              : 'text-destructive',
                                    )}
                                >
                                    <Arrow className="size-3.5" aria-hidden />
                                    {`${down ? '−' : '+'}${num(Math.abs(item.change), 1)}%`}
                                </dd>
                            )}
                            {item.trend.length > 1 && (
                                <dd className="mt-auto pt-3">
                                    <Spark values={item.trend} />
                                </dd>
                            )}
                        </div>
                    );
                })}
            </dl>
        </Shell>
    );
}

export function Products({ title, currency, items }: Cards['products']) {
    const [view, setView] = useState<'list' | 'table'>('list');
    const [order, setOrder] = useState<'given' | 'price' | 'rating'>('given');
    const sorted = [...items].sort((a, b) =>
        order === 'price' ? a.price - b.price : order === 'rating' ? (b.rating ?? 0) - (a.rating ?? 0) : 0,
    );
    const specs = [...new Set(items.flatMap((item) => item.specs.map((spec) => spec.name)))];

    return (
        <Shell>
            <Head title={title}>
                {specs.length > 0 && items.length > 1 && (
                    <Segments
                        label={t('How to show it')}
                        value={view}
                        options={{ list: t('Main points'), table: t('Side by side') }}
                        onChange={setView}
                    />
                )}
            </Head>
            {view === 'list' ? (
                <>
                    {items.length > 2 && (
                        <div className="flex gap-4 px-5 pointer-coarse:flex-wrap pointer-coarse:gap-y-0 pb-1 text-[13px]">
                            {(
                                [
                                    ['given', t('Advised')],
                                    ['price', t('Cheaper')],
                                    ['rating', t('Best rated')],
                                ] as const
                            ).map(([key, name]) => (
                                <button
                                    key={key}
                                    type="button"
                                    aria-pressed={order === key}
                                    className="min-h-7 text-muted-foreground hover:text-foreground aria-pressed:font-medium aria-pressed:text-foreground pointer-coarse:shrink-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                                    onClick={() => setOrder(key)}
                                >
                                    {name}
                                </button>
                            ))}
                        </div>
                    )}
                    <ol className="divide-y px-5 pb-2">
                        {sorted.map((item) => (
                            <li key={item.name} className="py-4">
                                <div className="flex items-start justify-between gap-4">
                                    <div className="min-w-0">
                                        <p className="flex flex-wrap items-center gap-2 text-[15px] font-medium">
                                            {item.link ? (
                                                <a
                                                    href={item.link}
                                                    target="_blank"
                                                    rel="noreferrer nofollow"
                                                    className="hover:underline pointer-coarse:min-h-10 pointer-coarse:min-w-10 pointer-coarse:py-2.5"
                                                >
                                                    {item.name}
                                                </a>
                                            ) : (
                                                item.name
                                            )}
                                            {item.best && <Pill tone="brand">{t('Best choice')}</Pill>}
                                        </p>
                                        {item.rating !== null && <Stars rating={item.rating} />}
                                    </div>
                                    <p className="shrink-0 text-lg font-semibold tabular-nums">
                                        {cash(item.price, currency)}
                                    </p>
                                </div>
                                <ul className="mt-2 grid gap-x-6 gap-y-1 @md:grid-cols-2">
                                    {item.pluses.map((text) => (
                                        <li key={text} className="flex gap-2">
                                            <CheckIcon
                                                className="mt-0.5 size-4 shrink-0 text-good"
                                                aria-label={t('Plus')}
                                            />
                                            {text}
                                        </li>
                                    ))}
                                    {item.minuses.map((text) => (
                                        <li key={text} className="flex gap-2 text-muted-foreground">
                                            <MinusIcon className="mt-0.5 size-4 shrink-0" aria-label={t('Minus')} />
                                            {text}
                                        </li>
                                    ))}
                                </ul>
                            </li>
                        ))}
                    </ol>
                </>
            ) : (
                <div className="overflow-x-auto px-5 pb-4" tabIndex={0}>
                    <table className="w-full tabular-nums">
                        <thead>
                            <tr className="border-b">
                                <td />
                                {items.map((item) => (
                                    <th
                                        key={item.name}
                                        scope="col"
                                        className="min-w-28 py-2.5 ps-4 text-start align-top font-medium"
                                    >
                                        {item.name}
                                    </th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            <tr className="border-b">
                                <th scope="row" className="py-2.5 text-start font-normal text-muted-foreground">
                                    {t('Price')}
                                </th>
                                {items.map((item) => (
                                    <td key={item.name} className="py-2.5 ps-4 font-medium">
                                        {cash(item.price, currency)}
                                    </td>
                                ))}
                            </tr>
                            {specs.map((name) => (
                                <tr key={name} className="border-b last:border-0">
                                    <th scope="row" className="py-2.5 text-start font-normal text-muted-foreground">
                                        {name}
                                    </th>
                                    {items.map((item) => (
                                        <td key={item.name} className="py-2.5 ps-4">
                                            {item.specs.find((spec) => spec.name === name)?.value ?? '–'}
                                        </td>
                                    ))}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
        </Shell>
    );
}

export function Decision({ title, options, criteria }: Cards['decision']) {
    const [weights, setWeights] = useState(() => criteria.map((one) => Math.min(5, Math.max(0, one.weight))));
    const whole = weights.reduce((sum, weight) => sum + weight, 0) || 1;
    const scores = options.map(
        (_, option) => criteria.reduce((sum, one, index) => sum + one.scores[option] * weights[index], 0) / whole,
    );
    const best = Math.max(...scores);
    const words = [t('not important'), t('a little'), t('some'), t('important'), t('very'), t('most of all')];

    return (
        <Shell>
            <Head title={title} note={t('Move what matters to you and the winner may change')} />
            <ol className="flex flex-col gap-3 px-5 pb-5">
                {options.map((option, index) => (
                    <li key={index}>
                        <div className="flex items-baseline justify-between gap-3">
                            <span className={cn('min-w-0', scores[index] === best && 'font-semibold')}>{option}</span>
                            <span className="font-medium tabular-nums">{num(scores[index], 1)}</span>
                        </div>
                        <div className="mt-1.5 h-2.5 rounded-e-[4px] bg-accent">
                            <div
                                className={cn(
                                    'h-full rounded-e-[4px] transition-[width] duration-300',
                                    scores[index] === best ? 'bg-brand' : 'bg-input',
                                )}
                                style={{ width: `${scores[index] * 10}%` }}
                            />
                        </div>
                    </li>
                ))}
            </ol>
            <div className="grid gap-x-8 gap-y-3 border-t px-5 py-4 @md:grid-cols-2">
                {criteria.map((one, index) => (
                    <Slide
                        key={index}
                        label={one.name}
                        shown={words[Math.round(weights[index])]}
                        value={weights[index]}
                        min={0}
                        max={5}
                        step={1}
                        onChange={(weight) => setWeights(weights.map((known, at) => (at === index ? weight : known)))}
                    />
                ))}
            </div>
        </Shell>
    );
}

const FIRST_EVENTS = 6;

export function Timeline({ title, events }: Cards['timeline']) {
    const [all, setAll] = useState(events.length <= FIRST_EVENTS + 1);
    const shown = all ? events : events.slice(0, FIRST_EVENTS);

    return (
        <Shell>
            <Head title={title} />
            <ol className="px-5 pt-1 pb-3">
                {shown.map((event, index) => (
                    <li key={index} className="relative ps-7 pb-5 last:pb-2">
                        <i
                            aria-hidden
                            className="absolute start-0.5 top-1.5 size-2.5 rounded-full bg-card ring-2 ring-brand"
                        />
                        {index < shown.length - 1 && (
                            <i aria-hidden className="absolute start-[6.5px] top-5.5 bottom-0 w-px bg-input" />
                        )}
                        <p className="text-[13px] font-medium text-brand tabular-nums">{event.when}</p>
                        <p className="text-[15px] font-medium">{event.title}</p>
                        {event.text && <p className="mt-0.5 text-muted-foreground">{event.text}</p>}
                    </li>
                ))}
            </ol>
            {!all && (
                <footer className="border-t px-3 py-2">
                    <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
                        {t('Show the rest: :count', { count: events.length - FIRST_EVENTS })}
                    </Button>
                </footer>
            )}
        </Shell>
    );
}

const crest = (name: string) =>
    (/\s/.test(name)
        ? name
              .split(/\s+/)
              .map((word) => word[0])
              .join('')
        : name
    )
        .slice(0, 3)
        .toUpperCase();

export function Game(game: Cards['game']) {
    const { home, away, home_score, away_score, events, stats } = game;
    const [view, setView] = useState<'events' | 'stats'>(events.length > 0 ? 'events' : 'stats');
    const teams = [
        { name: home, color: 'var(--series-1)', won: home_score > away_score },
        { name: away, color: 'var(--series-2)', won: away_score > home_score },
    ];
    const Team = ({ name, color, won }: (typeof teams)[number]) => (
        <div className="flex min-w-0 flex-1 flex-col items-center gap-2 text-center">
            <span
                aria-hidden
                className="grid size-12 place-items-center rounded-full border-2 text-[13px] font-semibold"
                style={{ borderColor: color }}
            >
                {crest(name)}
            </span>
            <span className={cn('leading-tight wrap-anywhere', won && 'font-semibold')}>{name}</span>
        </div>
    );

    return (
        <Shell>
            <div className="px-5 pt-4.5 pb-5 text-center">
                <h2 className="text-[13px] font-normal text-muted-foreground">{game.competition}</h2>
                <div className="mt-3 flex items-start justify-between gap-3">
                    <Team {...teams[0]} />
                    <div className="shrink-0 pt-1">
                        <p className="text-4xl font-semibold tracking-tight tabular-nums">
                            {num(home_score, 0)}
                            <span className="mx-2 text-muted-foreground">:</span>
                            {num(away_score, 0)}
                        </p>
                        <p className="mt-1 text-[13px] text-muted-foreground">{game.status}</p>
                    </div>
                    <Team {...teams[1]} />
                </div>
            </div>
            {events.length > 0 && stats.length > 0 && (
                <div className="flex justify-center pb-3">
                    <Segments
                        label={t('Details')}
                        value={view}
                        options={{ events: t('Events'), stats: t('Numbers') }}
                        onChange={setView}
                    />
                </div>
            )}
            {view === 'events' && events.length > 0 && (
                <ol className="border-t px-5 py-3">
                    {events.map((event, index) => (
                        <li
                            key={index}
                            className={cn(
                                'grid grid-cols-[1fr_3.5rem_1fr] items-center py-1.5',
                                event.side === 'home' && 'text-end',
                            )}
                        >
                            <span className="col-start-1 row-start-1">{event.side === 'home' && event.text}</span>
                            <span className="col-start-2 row-start-1 text-center text-[13px] text-muted-foreground tabular-nums">
                                {event.minute}
                            </span>
                            <span className="col-start-3 row-start-1">{event.side === 'away' && event.text}</span>
                        </li>
                    ))}
                </ol>
            )}
            {view === 'stats' && stats.length > 0 && (
                <dl className="flex flex-col gap-3 border-t px-5 py-4">
                    {stats.map((stat, index) => (
                        <div key={index}>
                            <div className="flex justify-between tabular-nums">
                                <dd className="font-medium">{num(stat.home, 1)}</dd>
                                <dt className="text-muted-foreground">{stat.name}</dt>
                                <dd className="font-medium">{num(stat.away, 1)}</dd>
                            </div>
                            <div aria-hidden className="mt-1 flex h-1.5 gap-0.5">
                                <i
                                    className="rounded-s-[4px] bg-[var(--series-1)]"
                                    style={{ flexGrow: stat.home || 0.01 }}
                                />
                                <i
                                    className="rounded-e-[4px] bg-[var(--series-2)]"
                                    style={{ flexGrow: stat.away || 0.01 }}
                                />
                            </div>
                        </div>
                    ))}
                </dl>
            )}
        </Shell>
    );
}
