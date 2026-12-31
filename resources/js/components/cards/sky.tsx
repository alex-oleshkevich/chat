import {
    CloudDrizzleIcon,
    CloudFogIcon,
    CloudHailIcon,
    CloudIcon,
    CloudLightningIcon,
    CloudMoonIcon,
    CloudRainIcon,
    CloudRainWindIcon,
    CloudSnowIcon,
    CloudSunIcon,
    DropletsIcon,
    MoonIcon,
    SunIcon,
    UmbrellaIcon,
    WindIcon,
} from 'lucide-react';
import { useState } from 'react';

import { locale, t } from '@/lib/i18n';
import { usePreference } from '@/lib/storage';
import { cn } from 'cn';

import { num, Shell } from './parts';
import type { Cards, Hour } from './types';

function skyOf(name: string) {
    const [sky, time] = name.split('_');
    const night = time === 'night';
    if (sky.includes('thunder')) {
        return { look: 'thunder', Icon: CloudLightningIcon, words: t('Thunderstorm') };
    }
    if (sky.includes('sleet')) {
        return { look: 'snow', Icon: CloudHailIcon, words: t('Sleet') };
    }
    if (sky.includes('snow')) {
        return { look: 'snow', Icon: CloudSnowIcon, words: t('Snow') };
    }
    if (sky.startsWith('heavyrain')) {
        return { look: 'rain', Icon: CloudRainWindIcon, words: t('Heavy rain') };
    }
    if (sky.startsWith('lightrain')) {
        return { look: 'rain', Icon: CloudDrizzleIcon, words: t('Light rain') };
    }
    if (sky.includes('rain')) {
        return { look: 'rain', Icon: CloudRainIcon, words: t('Rain') };
    }
    switch (sky) {
        case 'clearsky':
            return { look: night ? 'night' : 'clear', Icon: night ? MoonIcon : SunIcon, words: t('Clear sky') };
        case 'fair':
            return {
                look: night ? 'night' : 'clear',
                Icon: night ? CloudMoonIcon : CloudSunIcon,
                words: t('Mostly clear'),
            };
        case 'partlycloudy':
            return {
                look: night ? 'night' : 'clouds',
                Icon: night ? CloudMoonIcon : CloudSunIcon,
                words: t('Partly cloudy'),
            };
        case 'fog':
            return { look: 'fog', Icon: CloudFogIcon, words: t('Fog') };
        default:
            return { look: night ? 'night' : 'clouds', Icon: CloudIcon, words: t('Cloudy') };
    }
}

interface Day {
    key: string;
    name: string;
    hours: Hour[];
    low: number;
    high: number;
    rain: number;
    sky: string;
}

function daysOf(forecast: Hour[], timeZone: string): Day[] {
    const keyOf = new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' });
    const hourOf = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit' });
    const nameOf = new Intl.DateTimeFormat(locale(), { timeZone, weekday: 'short', day: 'numeric' });
    const days = new Map<string, Hour[]>();
    for (const hour of forecast) {
        const key = keyOf.format(hour.at);
        days.set(key, [...(days.get(key) ?? []), hour]);
    }

    return [...days]
        .map(([key, hours], index) => {
            const degrees = hours.map((hour) => hour.degrees);
            const noon = hours.reduce((best, hour) =>
                Math.abs(Number(hourOf.format(hour.at)) - 13) < Math.abs(Number(hourOf.format(best.at)) - 13)
                    ? hour
                    : best,
            );

            return {
                key,
                name: index === 0 ? t('Today') : nameOf.format(hours[0].at),
                hours,
                low: Math.min(...degrees),
                high: Math.max(...degrees),
                rain: hours.reduce((sum, hour) => sum + hour.rain, 0),
                sky: noon.sky,
            };
        })
        .slice(0, 8);
}

export function Weather({ place, timezone, forecast }: Cards['weather']) {
    const [scale, setScale] = usePreference<'c' | 'f'>('degrees', 'c');
    const [chosen, setChosen] = useState(0);
    const days = daysOf(forecast, timezone);
    const day = days[chosen];
    const now = chosen === 0 ? forecast[0] : day.hours.reduce((a, b) => (b.degrees > a.degrees ? b : a));
    const sky = skyOf(chosen === 0 ? now.sky : day.sky);
    // A short rest of today is continued with the night.
    const hours = chosen === 0 ? forecast.slice(0, 24) : day.hours.length > 0 ? day.hours : forecast.slice(0, 24);
    const degrees = (value: number) => `${num(scale === 'f' ? value * 1.8 + 32 : value, 0).replace('-', '−')}°`;
    const time = new Intl.DateTimeFormat(locale(), { timeZone: timezone, hour: '2-digit', minute: '2-digit' });
    const hourName = new Intl.DateTimeFormat(locale(), {
        timeZone: timezone,
        hour: 'numeric',
        minute: locale() === 'en' ? undefined : '2-digit',
    });
    const wet = hours.some((hour) => hour.rain >= 0.1);
    const [low, high] = [Math.min(...days.map((one) => one.low)), Math.max(...days.map((one) => one.high))];
    const across = (value: number) => ((value - low) / (high - low || 1)) * 100;

    return (
        <Shell>
            <div className="sky px-5 pt-4.5 pb-4" data-sky={sky.look}>
                <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                        <h2 className="truncate text-base font-semibold tracking-tight">{place}</h2>
                        <p>{chosen === 0 ? t('Now, :time', { time: time.format(now.at) }) : day.name}</p>
                    </div>
                    <div role="group" aria-label={t('Degrees')} className="flex rounded-lg bg-black/20 p-0.5">
                        {(['c', 'f'] as const).map((one) => (
                            <button
                                key={one}
                                type="button"
                                aria-pressed={scale === one}
                                className={cn(
                                    'h-7 min-w-8 rounded-md px-1.5 text-[13px] focus-visible:outline-white pointer-coarse:h-10 pointer-coarse:min-w-10',
                                    scale === one && 'bg-white font-medium text-[#18181c]',
                                )}
                                onClick={() => setScale(one)}
                            >
                                °{one.toUpperCase()}
                            </button>
                        ))}
                    </div>
                </div>
                <div className="mt-3 flex items-center gap-4">
                    <sky.Icon className="size-14 shrink-0" strokeWidth={1.4} aria-hidden />
                    <p className="text-6xl leading-none font-semibold tracking-tighter tabular-nums">
                        {degrees(now.degrees)}
                    </p>
                    <p className="min-w-0">
                        <span className="block text-base font-medium">{sky.words}</span>
                        {t('Feels like :degrees', { degrees: degrees(now.feels) })}
                    </p>
                </div>
                <dl className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5">
                    {[
                        { Icon: WindIcon, name: t('Wind'), value: t(':speed m/s', { speed: num(now.wind, 0) }) },
                        { Icon: DropletsIcon, name: t('Humidity'), value: `${num(now.humidity, 0)}%` },
                        { Icon: UmbrellaIcon, name: t('Rain'), value: t(':count mm', { count: num(day.rain, 1) }) },
                    ].map(({ Icon, name, value }) => (
                        <div key={name} className="flex items-center gap-1.5">
                            <Icon className="size-4" aria-hidden />
                            <dt>{name}</dt>
                            <dd className="font-medium">{value}</dd>
                        </div>
                    ))}
                </dl>
            </div>
            <ol
                key={day.key}
                tabIndex={0}
                aria-label={t('By the hour')}
                className="flex overflow-x-auto border-b px-2.5 py-3 [scrollbar-width:none]"
            >
                {hours.map((hour, index) => {
                    const { Icon, words } = skyOf(hour.sky);

                    return (
                        <li key={hour.at} className="flex min-w-13 flex-1 flex-col items-center gap-1.5">
                            <span className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                                {chosen === 0 && index === 0 ? t('Now') : hourName.format(hour.at)}
                            </span>
                            <Icon className="size-5" aria-label={words} strokeWidth={1.7} />
                            <span className="font-medium tabular-nums">{degrees(hour.degrees)}</span>
                            {wet && (
                                <span className="h-4 text-xs text-brand tabular-nums">
                                    {hour.rain >= 0.1 && num(hour.rain, 1)}
                                </span>
                            )}
                        </li>
                    );
                })}
            </ol>
            <div role="group" aria-label={t('Days')} className="p-2">
                {days.map((one, index) => {
                    const { Icon, words } = skyOf(one.sky);

                    return (
                        <button
                            key={one.key}
                            type="button"
                            aria-pressed={index === chosen}
                            className={cn(
                                'grid h-9 w-full grid-cols-[4.5rem_1.25rem_2.25rem_minmax(0,1fr)_2.25rem] items-center gap-3 rounded-lg px-3 text-start tabular-nums hover:bg-muted pointer-coarse:h-11',
                                index === chosen && 'bg-accent font-medium hover:bg-accent',
                            )}
                            onClick={() => setChosen(index)}
                        >
                            <span className="truncate first-letter:uppercase">{one.name}</span>
                            <Icon className="size-5" aria-label={words} strokeWidth={1.7} />
                            <span className="text-end text-muted-foreground">{degrees(one.low)}</span>
                            <span aria-hidden className="relative h-1.5 rounded-full bg-border">
                                <i
                                    className="absolute inset-y-0 rounded-full bg-brand"
                                    style={{
                                        insetInlineStart: `${across(one.low)}%`,
                                        insetInlineEnd: `${Math.min(94, 100 - across(one.high))}%`,
                                    }}
                                />
                            </span>
                            <span>{degrees(one.high)}</span>
                        </button>
                    );
                })}
            </div>
            <p className="px-5 pb-3.5 text-xs text-muted-foreground">
                {t('Forecast of :time, MET Norway', {
                    time: new Date(forecast[0].at).toLocaleString(locale(), {
                        timeZone: timezone,
                        day: 'numeric',
                        month: 'long',
                        hour: '2-digit',
                        minute: '2-digit',
                    }),
                })}
            </p>
        </Shell>
    );
}
