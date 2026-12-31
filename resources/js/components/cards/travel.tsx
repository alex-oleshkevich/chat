import { ArrowUpRightIcon, MapPinIcon, PlaneIcon } from 'lucide-react';
import { useState } from 'react';

import { Segments } from '@/components/segments';
import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import { locale, t, tn } from '@/lib/i18n';
import { cn } from 'cn';

import { cash, duration, Head, mapOf, Shell, Slide, Stars, useNow } from './parts';
import type { Cards } from './types';

const MapLink = ({ address, children }: { address: string; children: string }) => (
    <a
        href={mapOf(address)}
        target="_blank"
        rel="noreferrer"
        className="inline-flex items-start gap-1 text-[13px] text-brand hover:underline pointer-coarse:min-h-10 pointer-coarse:min-w-10 pointer-coarse:py-2.5"
    >
        <MapPinIcon className="mt-0.5 size-3.5 shrink-0" />
        {children}
    </a>
);

export function Trip({ title, days }: Cards['trip']) {
    const [chosen, setChosen] = useState(0);
    const day = days[chosen];
    const date = day.date && new Date(`${day.date}T12:00`);

    return (
        <Shell>
            <Head title={title} note={tn(days.length, ':count day', ':count days')} />
            {days.length > 1 && (
                <div className="flex px-5 pb-1">
                    <Segments
                        label={t('Days')}
                        value={String(chosen)}
                        options={Object.fromEntries(
                            days.map((_, index) => [String(index), t('Day :number', { number: index + 1 })]),
                        )}
                        onChange={(index) => setChosen(Number(index))}
                    />
                </div>
            )}
            <div className="px-5 pt-3 pb-5">
                <h3 className="font-medium">{day.title}</h3>
                {date && (
                    <p className="text-[13px] text-muted-foreground first-letter:uppercase">
                        {date.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' })}
                    </p>
                )}
                <ol className="mt-4">
                    {day.stops.map((stop, index) => (
                        <li key={index} className="group/stop grid grid-cols-[3rem_auto_minmax(0,1fr)] gap-x-3">
                            <span className="pt-px text-end text-muted-foreground tabular-nums">{stop.time}</span>
                            <span aria-hidden className="flex flex-col items-center">
                                <i className="mt-1.5 size-2.5 rounded-full bg-brand" />
                                {index < day.stops.length - 1 && <i className="mt-1.5 w-px flex-1 bg-input" />}
                            </span>
                            <div className="pb-5 group-last/stop:pb-0">
                                <p className="font-medium">{stop.name}</p>
                                {stop.note && <p className="text-muted-foreground">{stop.note}</p>}
                                {stop.address && (
                                    <MapLink address={`${stop.name}, ${stop.address}`}>{stop.address}</MapLink>
                                )}
                            </div>
                        </li>
                    ))}
                </ol>
            </div>
        </Shell>
    );
}

export function Places({ title, places }: Cards['places']) {
    const [order, setOrder] = useState<'given' | 'rating' | 'price'>('given');
    const sorted = [...places].sort((a, b) =>
        order === 'rating'
            ? (b.rating ?? 0) - (a.rating ?? 0)
            : order === 'price'
              ? (a.price ?? 9) - (b.price ?? 9)
              : 0,
    );
    const compares = places.length > 2 && places.some((place) => place.rating !== null || place.price !== null);

    return (
        <Shell>
            <Head title={title}>
                {compares && (
                    <Segments
                        label={t('Order')}
                        value={order}
                        options={{ given: t('Advised'), rating: t('Best rated'), price: t('Cheaper') }}
                        onChange={setOrder}
                    />
                )}
            </Head>
            <ol className="divide-y px-5 pb-2">
                {sorted.map((place) => (
                    <li key={place.name + place.address} className="flex gap-4 py-3.5">
                        <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-x-2.5">
                                <span className="font-medium">{place.name}</span>
                                {place.rating !== null && <Stars rating={place.rating} />}
                                {place.price !== null && (
                                    <span
                                        className="text-muted-foreground"
                                        aria-label={t('Price :level of 4', { level: place.price })}
                                    >
                                        {'$'.repeat(Math.max(1, Math.min(4, Math.round(place.price))))}
                                    </span>
                                )}
                            </p>
                            <p className="text-[13px] text-muted-foreground">
                                {[place.kind, place.hours].filter(Boolean).join(' · ')}
                            </p>
                            {place.note && <p className="mt-1">{place.note}</p>}
                            <MapLink address={`${place.name}, ${place.address}`}>{place.address}</MapLink>
                        </div>
                        {place.link && (
                            <Button
                                variant="outline"
                                size="sm"
                                nativeButton={false}
                                render={<a href={place.link} target="_blank" rel="noreferrer nofollow" />}
                            >
                                {t('Site')}
                                <ArrowUpRightIcon />
                            </Button>
                        )}
                    </li>
                ))}
            </ol>
        </Shell>
    );
}

export function Flights({ title, currency, flights }: Cards['flights']) {
    const [order, setOrder] = useState<'price' | 'minutes' | 'departs'>('price');
    const sorted = [...flights].sort((a, b) =>
        order === 'price'
            ? (a.price ?? Infinity) - (b.price ?? Infinity)
            : order === 'minutes'
              ? a.minutes - b.minutes
              : a.departs.localeCompare(b.departs),
    );
    const cheapest = Math.min(...flights.map((flight) => flight.price ?? Infinity));
    const time = (date: string) => new Date(date).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    const nextDays = (flight: (typeof flights)[number]) =>
        Math.round((Date.parse(flight.arrives.slice(0, 10)) - Date.parse(flight.departs.slice(0, 10))) / 86_400_000);

    return (
        <Shell>
            <Head title={title}>
                {flights.length > 1 && (
                    <Segments
                        label={t('Order')}
                        value={order}
                        options={{ price: t('Cheaper'), minutes: t('Faster'), departs: t('Earlier') }}
                        onChange={setOrder}
                    />
                )}
            </Head>
            <ol className="divide-y px-5 pb-2">
                {sorted.map((flight) => (
                    <li
                        key={flight.number + flight.departs}
                        className="grid items-center gap-x-6 gap-y-3 py-4 @md:grid-cols-[minmax(0,1fr)_auto]"
                    >
                        <div>
                            <div className="flex items-center gap-3">
                                <span className="text-xl font-semibold tracking-tight tabular-nums">
                                    {time(flight.departs)}
                                </span>
                                <span aria-hidden className="relative h-px flex-1 bg-input">
                                    <PlaneIcon className="absolute top-1/2 left-1/2 size-4 -translate-1/2 rotate-45 bg-card text-muted-foreground" />
                                </span>
                                <span className="text-xl font-semibold tracking-tight tabular-nums">
                                    {time(flight.arrives)}
                                    {nextDays(flight) > 0 && (
                                        <sup className="ms-0.5 text-xs font-medium text-attn">+{nextDays(flight)}</sup>
                                    )}
                                </span>
                            </div>
                            <div className="mt-0.5 flex justify-between text-[13px] text-muted-foreground">
                                <span>{flight.from}</span>
                                <span>
                                    {duration(flight.minutes)},{' '}
                                    {flight.stops === 0 ? t('direct') : tn(flight.stops, ':count stop', ':count stops')}
                                </span>
                                <span>{flight.to}</span>
                            </div>
                        </div>
                        <div className="flex items-center justify-between gap-3 @md:flex-col @md:items-end @md:gap-0.5">
                            {flight.price !== null && (
                                <span className="flex items-center gap-2 text-lg font-semibold tabular-nums">
                                    {flights.length > 1 && flight.price === cheapest && (
                                        <Pill tone="brand">{t('Cheapest')}</Pill>
                                    )}
                                    {cash(flight.price, currency)}
                                </span>
                            )}
                            {flight.link ? (
                                <a
                                    href={flight.link}
                                    target="_blank"
                                    rel="noreferrer nofollow"
                                    className="inline-flex items-center gap-1 text-[13px] text-brand hover:underline pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                                >
                                    {flight.airline} {flight.number}
                                    <ArrowUpRightIcon className="size-3.5" />
                                </a>
                            ) : (
                                <span className="text-[13px] text-muted-foreground">
                                    {flight.airline} {flight.number}
                                </span>
                            )}
                        </div>
                    </li>
                ))}
            </ol>
        </Shell>
    );
}

const HALF_HOUR = 1_800_000;

function hourIn(at: number, timeZone: string) {
    const [hour, minute] = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit' })
        .format(at)
        .split(':')
        .map(Number);

    return hour + minute / 60;
}

const dayIn = (at: number, timeZone: string) => new Intl.DateTimeFormat('en-CA', { timeZone }).format(at);

export function Clock({ title, cities }: Cards['clock']) {
    const now = useNow(10_000);
    const [shift, setShift] = useState(0);
    const at = shift === 0 ? now : Math.round(now / HALF_HOUR) * HALF_HOUR + shift * HALF_HOUR;
    const home = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const works = cities.map((city) => {
        const hour = hourIn(at, city.timezone);

        return hour >= 9 && hour < 18;
    });

    return (
        <Shell>
            <Head title={title}>{works.every(Boolean) && <Pill tone="brand">{t('Everyone is at work')}</Pill>}</Head>
            <ul className="divide-y px-5">
                {cities.map((city, index) => {
                    const hour = hourIn(at, city.timezone);
                    const days = Math.round(
                        (Date.parse(dayIn(at, city.timezone)) - Date.parse(dayIn(now, home))) / 86_400_000,
                    );

                    return (
                        <li key={city.name} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 py-3">
                            <div className="min-w-0">
                                <p className="truncate font-medium">{city.name}</p>
                                <p className="text-[13px] text-muted-foreground">
                                    {works[index]
                                        ? t('Working hours')
                                        : hour >= 23 || hour < 7
                                          ? t('Night')
                                          : t('Free time')}
                                    {days !== 0 &&
                                        `, ${new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(days, 'day')}`}
                                </p>
                            </div>
                            <p className="text-2xl font-semibold tracking-tight tabular-nums">
                                {new Intl.DateTimeFormat(locale(), {
                                    timeZone: city.timezone,
                                    hour: '2-digit',
                                    minute: '2-digit',
                                }).format(at)}
                            </p>
                            <span aria-hidden className="relative col-span-2 mt-2 h-1.5 rounded-full bg-accent">
                                <i className="absolute inset-y-0 left-[37.5%] w-[37.5%] rounded-full bg-mark" />
                                <i
                                    className={cn(
                                        'absolute top-1/2 size-3 -translate-1/2 rounded-full ring-2 ring-card',
                                        works[index] ? 'bg-brand' : 'bg-muted-foreground',
                                    )}
                                    style={{ left: `${(hour / 24) * 100}%` }}
                                />
                            </span>
                        </li>
                    );
                })}
            </ul>
            <div className="flex items-end gap-4 border-t px-5 py-4">
                <div className="flex-1">
                    <Slide
                        label={t('Look ahead')}
                        shown={shift === 0 ? t('Now') : `+${duration(shift * 30)}`}
                        value={shift}
                        min={0}
                        max={48}
                        step={1}
                        onChange={setShift}
                    />
                </div>
                <Button size="sm" variant="secondary" disabled={shift === 0} onClick={() => setShift(0)}>
                    {t('Now')}
                </Button>
            </div>
        </Shell>
    );
}
