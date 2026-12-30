import { useState, type KeyboardEvent, type PointerEvent } from 'react';

import { t } from '@/lib/i18n';
import { cn } from 'cn';

import type { Series } from './types';

export const seriesColor = (index: number) => `var(--series-${index + 1})`;

function ticksOf(low: number, high: number) {
    const rough = (high - low || Math.abs(high) || 1) / 3;
    const power = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].map((one) => one * power).find((one) => one >= rough) ?? rough;
    const first = Math.floor(low / step);
    const last = Math.ceil(high / step);

    return Array.from({ length: Math.max(2, last - first + 1) }, (_, index) => (first + index) * step);
}

interface PlotProps {
    label: string;
    labels: string[];
    series: Series[];
    look: 'line' | 'area' | 'bar';
    /** Places of the series in the palette, so a hidden one does not repaint the rest. */
    colors?: number[];
    format: (value: number) => string;
    /** For the scale at the side, when it needs fewer words. */
    formatTick?: (value: number) => string;
    className?: string;
}

export function Plot({
    label,
    labels,
    series,
    look,
    colors = series.map((_, index) => index),
    format,
    formatTick = format,
    className,
}: PlotProps) {
    const [at, setAt] = useState<number>();
    const all = series.flatMap((line) => line.values);
    const zero = look === 'bar' || look === 'area';
    const [low, high] = [Math.min(...all, ...(zero ? [0] : [])), Math.max(...all, ...(zero ? [0] : []))];
    const ticks = ticksOf(low, high);
    const [bottom, top] = [ticks[0], ticks[ticks.length - 1]];
    const up = (value: number) => ((value - bottom) / (top - bottom)) * 100;
    const bars = look === 'bar';
    const across = (index: number) =>
        bars ? ((index + 0.5) / labels.length) * 100 : labels.length > 1 ? (index / (labels.length - 1)) * 100 : 50;
    const stride = Math.ceil(labels.length / (labels.length > 8 ? 5 : 8));
    const marks = labels
        .map((_, index) => index)
        .filter((index) => (bars || labels.length <= 8 ? index % stride === 0 : false));
    if (marks.length === 0) {
        marks.push(...[0, 1, 2, 3, 4].map((place) => Math.round((place * (labels.length - 1)) / 4)));
    }

    function point(event: PointerEvent<HTMLDivElement>) {
        const box = event.currentTarget.getBoundingClientRect();
        const share = (event.clientX - box.left) / box.width;
        const index = bars ? Math.floor(share * labels.length) : Math.round(share * (labels.length - 1));
        setAt(Math.max(0, Math.min(labels.length - 1, index)));
    }

    function move(event: KeyboardEvent) {
        const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
        if (by) {
            event.preventDefault();
            setAt(Math.max(0, Math.min(labels.length - 1, (at ?? labels.length - 1 - by) + by)));
        }
    }

    const told =
        at === undefined
            ? ''
            : `${labels[at]}: ${series.map((line) => `${line.name} ${format(line.values[at])}`).join(', ')}`;

    return (
        <div dir="ltr" className={cn('grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5', className)}>
            <div
                role="slider"
                tabIndex={0}
                aria-label={label}
                aria-valuemin={0}
                aria-valuemax={labels.length - 1}
                aria-valuenow={at ?? labels.length - 1}
                aria-valuetext={told || t('Move with the arrows to read the values')}
                className="relative h-44 touch-pan-y rounded-sm"
                onPointerMove={point}
                onPointerDown={point}
                onPointerLeave={() => setAt(undefined)}
                onKeyDown={move}
                onBlur={() => setAt(undefined)}
            >
                {ticks.map((tick) => (
                    <i
                        key={tick}
                        className={cn('absolute inset-x-0 h-px', tick === 0 ? 'bg-input' : 'bg-border')}
                        style={{ bottom: `${up(tick)}%` }}
                    />
                ))}
                {bars ? (
                    <div className="absolute inset-0 flex">
                        {labels.map((name, index) => (
                            <div
                                key={index}
                                title={name}
                                className={cn(
                                    'relative min-w-0 flex-1 transition-opacity',
                                    at !== undefined && at !== index && 'opacity-45',
                                )}
                            >
                                <div className="absolute inset-x-[12%] inset-y-0 flex justify-center gap-0.5">
                                    {' '}
                                    {series.map((line, place) => {
                                        const value = line.values[index];
                                        const height = Math.abs(up(value) - up(0));

                                        return (
                                            <i
                                                key={place}
                                                className={cn(
                                                    'relative block w-full max-w-6',
                                                    value < 0 ? 'rounded-b-[4px]' : 'rounded-t-[4px]',
                                                )}
                                                style={{
                                                    background: seriesColor(colors[place]),
                                                    height: `${height}%`,
                                                    top: `${100 - Math.max(up(value), up(0))}%`,
                                                }}
                                            />
                                        );
                                    })}
                                </div>
                            </div>
                        ))}
                    </div>
                ) : (
                    <svg
                        viewBox="0 0 100 100"
                        preserveAspectRatio="none"
                        className="absolute inset-0 size-full overflow-visible"
                        aria-hidden
                    >
                        {series.map((line, place) => {
                            const path = line.values
                                .map((value, index) => `${across(index).toFixed(2)},${(100 - up(value)).toFixed(2)}`)
                                .join(' ');

                            return (
                                <g key={place}>
                                    {look === 'area' && (
                                        <polygon
                                            points={`0,${100 - up(0)} ${path} 100,${100 - up(0)}`}
                                            fill={seriesColor(colors[place])}
                                            opacity={0.12}
                                        />
                                    )}
                                    <polyline
                                        points={path}
                                        fill="none"
                                        stroke={seriesColor(colors[place])}
                                        strokeWidth={2}
                                        strokeLinejoin="round"
                                        strokeLinecap="round"
                                        vectorEffect="non-scaling-stroke"
                                    />
                                </g>
                            );
                        })}
                    </svg>
                )}
                {at !== undefined && (
                    <>
                        {!bars && (
                            <>
                                <i
                                    className="absolute inset-y-0 w-px bg-muted-foreground/60"
                                    style={{ left: `${across(at)}%` }}
                                />
                                {series.map((line, place) => (
                                    <i
                                        key={place}
                                        className="absolute size-2.5 -translate-x-1/2 translate-y-1/2 rounded-full ring-2 ring-card"
                                        style={{
                                            left: `${across(at)}%`,
                                            bottom: `${up(line.values[at])}%`,
                                            background: seriesColor(colors[place]),
                                        }}
                                    />
                                ))}
                            </>
                        )}
                        <div
                            className="pointer-events-none absolute -top-2 z-10 rounded-xl bg-popover px-3 py-2 text-[13px] whitespace-nowrap shadow-float"
                            style={{
                                left: `${across(at)}%`,
                                transform: `translateX(${across(at) > 50 ? 'calc(-100% - 10px)' : '10px'})`,
                            }}
                        >
                            <p className="text-muted-foreground">{labels[at]}</p>
                            {series.map((line, place) => (
                                <p key={place} className="flex items-center gap-2">
                                    <i
                                        className="size-2 rounded-full"
                                        style={{ background: seriesColor(colors[place]) }}
                                    />
                                    {series.length > 1 && <span className="flex-1">{line.name}</span>}
                                    <span className="font-medium tabular-nums">{format(line.values[at])}</span>
                                </p>
                            ))}
                        </div>
                    </>
                )}
            </div>
            <div aria-hidden className="relative text-xs text-muted-foreground tabular-nums">
                {ticks.map((tick) => (
                    <span key={tick} className="invisible block h-0">
                        {formatTick(tick)}
                    </span>
                ))}
                {ticks.map((tick) => (
                    <span
                        key={tick}
                        className="absolute left-0 translate-y-1/2 leading-none"
                        style={{ bottom: `${up(tick)}%` }}
                    >
                        {formatTick(tick)}
                    </span>
                ))}
            </div>
            <div aria-hidden className="relative mt-2 h-4 text-xs text-muted-foreground">
                {marks.map((index, place) => (
                    <span
                        key={index}
                        className={cn('absolute truncate', marks.length > 4 && place % 2 === 1 && '@max-sm:hidden')}
                        style={{
                            left: `${across(index)}%`,
                            maxWidth: `${96 / marks.length}%`,
                            transform: `translateX(${bars ? '-50%' : `${-across(index)}%`})`,
                        }}
                    >
                        {labels[index]}
                    </span>
                ))}
            </div>
        </div>
    );
}

export function Spark({ values, color = 'var(--series-1)' }: { values: number[]; color?: string }) {
    const [low, high] = [Math.min(...values), Math.max(...values)];
    const points = values.map(
        (value, index) =>
            `${((index / (values.length - 1)) * 100).toFixed(1)},${(28 - ((value - low) / (high - low || 1)) * 24).toFixed(1)}`,
    );

    return (
        <svg viewBox="0 0 100 32" preserveAspectRatio="none" className="h-8 w-full" aria-hidden>
            <polygon points={`0,32 ${points.join(' ')} 100,32`} fill={color} opacity={0.1} />
            <polyline
                points={points.join(' ')}
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
            />
        </svg>
    );
}

export function Legend({
    names,
    colors,
    hidden,
    onToggle,
}: {
    names: string[];
    colors?: number[];
    hidden?: number[];
    onToggle?: (index: number) => void;
}) {
    return (
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
            {names.map((name, index) => {
                const inside = (
                    <>
                        <i
                            className="size-2.5 rounded-full"
                            style={{ background: seriesColor(colors?.[index] ?? index) }}
                        />
                        {name}
                    </>
                );

                return (
                    <li key={index}>
                        {onToggle ? (
                            <button
                                type="button"
                                aria-pressed={!hidden?.includes(index)}
                                className={cn(
                                    'flex min-h-6 items-center gap-1.5 pointer-coarse:min-h-10 pointer-coarse:min-w-10',
                                    hidden?.includes(index) && 'line-through opacity-60',
                                )}
                                onClick={() => onToggle(index)}
                            >
                                {inside}
                            </button>
                        ) : (
                            <span className="flex min-h-6 items-center gap-1.5">{inside}</span>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}
