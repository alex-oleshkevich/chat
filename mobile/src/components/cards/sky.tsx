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
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import type { Cards, Hour } from '@/components/cards/types';
import { Txt } from '@/components/ui';
import { locale, t } from '@/lib/i18n';
import { capital, clockIn, num } from '@/lib/numbers';
import { useKept } from '@/lib/storage';
import { useColors } from '@/lib/theme';

import { Big, Note, Num, Shell, styles as parts } from './parts';

const SKIES = {
    clear: ['#114f9f', '#2673c4'],
    night: ['#0d1633', '#2a3872'],
    rain: ['#263a4e', '#46607a'],
    snow: ['#46617d', '#58748f'],
    fog: ['#55606b', '#67727d'],
    thunder: ['#25243f', '#4a4472'],
    clouds: ['#3f5468', '#58708a'],
} as const;

function skyOf(name: string) {
    const [sky, time] = name.split('_');
    const night = time === 'night';
    if (sky.includes('thunder')) {
        return { look: 'thunder', Icon: CloudLightningIcon, words: t('Thunderstorm') } as const;
    }
    if (sky.includes('sleet')) {
        return { look: 'snow', Icon: CloudHailIcon, words: t('Sleet') } as const;
    }
    if (sky.includes('snow')) {
        return { look: 'snow', Icon: CloudSnowIcon, words: t('Snow') } as const;
    }
    if (sky.startsWith('heavyrain')) {
        return { look: 'rain', Icon: CloudRainWindIcon, words: t('Heavy rain') } as const;
    }
    if (sky.startsWith('lightrain')) {
        return { look: 'rain', Icon: CloudDrizzleIcon, words: t('Light rain') } as const;
    }
    if (sky.includes('rain')) {
        return { look: 'rain', Icon: CloudRainIcon, words: t('Rain') } as const;
    }
    const half = night ? CloudMoonIcon : CloudSunIcon;
    switch (sky) {
        case 'clearsky':
            return {
                look: night ? 'night' : 'clear',
                Icon: night ? MoonIcon : SunIcon,
                words: t('Clear sky'),
            } as const;
        case 'fair':
            return { look: night ? 'night' : 'clear', Icon: half, words: t('Mostly clear') } as const;
        case 'partlycloudy':
            return { look: night ? 'night' : 'clouds', Icon: half, words: t('Partly cloudy') } as const;
        case 'fog':
            return { look: 'fog', Icon: CloudFogIcon, words: t('Fog') } as const;
        default:
            return { look: night ? 'night' : 'clouds', Icon: CloudIcon, words: t('Cloudy') } as const;
    }
}

function daysOf(forecast: Hour[], timeZone: string) {
    const days = new Map<string, Hour[]>();
    for (const hour of forecast) {
        const { day } = clockIn(hour.at, timeZone);
        days.set(day, [...(days.get(day) ?? []), hour]);
    }
    const fromNoon = ({ at }: Hour) => Math.abs(clockIn(at, timeZone).hour - 13);

    return [...days]
        .map(([key, hours], index) => {
            const degrees = hours.map((hour) => hour.degrees);

            return {
                key,
                name:
                    index === 0
                        ? t('Today')
                        : new Date(hours[0].at).toLocaleDateString(locale(), {
                              timeZone,
                              weekday: 'short',
                              day: 'numeric',
                          }),
                hours,
                low: Math.min(...degrees),
                high: Math.max(...degrees),
                rain: hours.reduce((sum, hour) => sum + hour.rain, 0),
                sky: hours.reduce((best, hour) => (fromNoon(hour) < fromNoon(best) ? hour : best)).sky,
            };
        })
        .slice(0, 8);
}

export function Weather({ place, timezone, forecast }: Cards['weather']) {
    const colors = useColors();
    const [scale, setScale] = useKept<'c' | 'f'>('degrees', 'c');
    const [chosen, setChosen] = useState(0);
    const days = daysOf(forecast, timezone);
    const day = days[chosen];
    const now = chosen === 0 ? forecast[0] : day.hours.reduce((a, b) => (b.degrees > a.degrees ? b : a));
    const sky = skyOf(chosen === 0 ? now.sky : day.sky);
    // A short rest of today is continued with the night.
    const hours = chosen === 0 ? forecast.slice(0, 24) : day.hours;
    const degrees = (value: number) => `${num(scale === 'f' ? value * 1.8 + 32 : value, 0).replace('-', '−')}°`;
    const time = (at: number) =>
        new Date(at).toLocaleTimeString(locale(), { timeZone: timezone, hour: '2-digit', minute: '2-digit' });
    const wet = hours.some((hour) => hour.rain >= 0.1);
    const [low, high] = [Math.min(...days.map((one) => one.low)), Math.max(...days.map((one) => one.high))];
    const across = (value: number) => ((value - low) / (high - low || 1)) * 100;
    const [from, to] = SKIES[sky.look];

    return (
        <Shell>
            <View
                style={{
                    padding: 18,
                    gap: 14,
                    backgroundColor: from,
                    experimental_backgroundImage: `linear-gradient(165deg, ${from}, ${to})`,
                }}
            >
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14 }}>
                    <View style={{ flex: 1 }}>
                        <Txt weight="bold" accessibilityRole="header" numberOfLines={1} style={styles.white}>
                            {place}
                        </Txt>
                        <Txt size="small" style={styles.white}>
                            {chosen === 0 ? t('Now, :time', { time: time(now.at) }) : capital(day.name)}
                        </Txt>
                    </View>
                    <View accessibilityLabel={t('Degrees')} style={styles.scale}>
                        {(['c', 'f'] as const).map((one) => (
                            <Pressable
                                key={one}
                                accessibilityRole="button"
                                accessibilityState={{ selected: scale === one }}
                                hitSlop={{ top: 6, bottom: 6 }}
                                style={[styles.degree, scale === one && { backgroundColor: '#fff' }]}
                                onPress={() => setScale(one)}
                            >
                                <Txt size="small" weight="medium" style={{ color: scale === one ? '#18181c' : '#fff' }}>
                                    {`°${one.toUpperCase()}`}
                                </Txt>
                            </Pressable>
                        ))}
                    </View>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
                    <sky.Icon size={52} strokeWidth={1.4} color="#fff" />
                    <Big size={54} style={styles.white}>
                        {degrees(now.degrees)}
                    </Big>
                    <View style={{ flex: 1 }}>
                        <Txt weight="medium" style={styles.white}>
                            {sky.words}
                        </Txt>
                        <Txt size="small" style={styles.white}>
                            {t('Feels like :degrees', { degrees: degrees(now.feels) })}
                        </Txt>
                    </View>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6 }}>
                    {[
                        { Icon: WindIcon, name: t('Wind'), value: t(':speed m/s', { speed: num(now.wind, 0) }) },
                        { Icon: DropletsIcon, name: t('Humidity'), value: `${num(now.humidity, 0)}%` },
                        { Icon: UmbrellaIcon, name: t('Rain'), value: t(':count mm', { count: num(day.rain, 1) }) },
                    ].map(({ Icon, name, value }) => (
                        <View key={name} style={[parts.row, { gap: 6 }]}>
                            <Icon size={15} color="#fff" />
                            <Txt size="small" style={styles.white}>
                                {`${name} `}
                                <Txt size="small" weight="medium" style={styles.white}>
                                    {value}
                                </Txt>
                            </Txt>
                        </View>
                    ))}
                </View>
            </View>
            <ScrollView
                key={day.key}
                horizontal
                accessibilityLabel={t('By the hour')}
                showsHorizontalScrollIndicator={false}
                style={{ borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line }}
                contentContainerStyle={{ paddingHorizontal: 10, paddingVertical: 12 }}
            >
                {hours.map((hour, index) => {
                    const { Icon, words } = skyOf(hour.sky);

                    return (
                        <View key={hour.at} style={{ minWidth: 54, alignItems: 'center', gap: 6 }}>
                            <Num size="small" tone="muted">
                                {chosen === 0 && index === 0 ? t('Now') : time(hour.at)}
                            </Num>
                            <Icon size={20} color={colors.text} strokeWidth={1.7} accessibilityLabel={words} />
                            <Num size="small" weight="medium">
                                {degrees(hour.degrees)}
                            </Num>
                            {wet && (
                                <Num size="tiny" tone="brand">
                                    {hour.rain >= 0.1 ? num(hour.rain, 1) : ' '}
                                </Num>
                            )}
                        </View>
                    );
                })}
            </ScrollView>
            <View accessibilityLabel={t('Days')} style={{ padding: 8 }}>
                {days.map((one, index) => {
                    const { Icon, words } = skyOf(one.sky);
                    const weight = index === chosen ? 'medium' : 'normal';

                    return (
                        <Pressable
                            key={one.key}
                            accessibilityRole="button"
                            accessibilityState={{ selected: index === chosen }}
                            style={[styles.day, index === chosen && { backgroundColor: colors.fill }]}
                            onPress={() => setChosen(index)}
                        >
                            <Txt size="small" weight={weight} numberOfLines={1} style={{ width: 66 }}>
                                {capital(one.name)}
                            </Txt>
                            <Icon size={19} color={colors.text} strokeWidth={1.7} accessibilityLabel={words} />
                            <Num size="small" tone="muted" style={{ width: 34, textAlign: 'right' }}>
                                {degrees(one.low)}
                            </Num>
                            <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: colors.edge }}>
                                <View
                                    style={{
                                        position: 'absolute',
                                        top: 0,
                                        bottom: 0,
                                        left: `${across(one.low)}%`,
                                        right: `${Math.min(94, 100 - across(one.high))}%`,
                                        borderRadius: 3,
                                        backgroundColor: colors.brand,
                                    }}
                                />
                            </View>
                            <Num size="small" weight={weight} style={{ width: 34 }}>
                                {degrees(one.high)}
                            </Num>
                        </Pressable>
                    );
                })}
            </View>
            <Note>
                {t('Forecast of :time, MET Norway', {
                    time: new Date(forecast[0].at).toLocaleString(locale(), {
                        timeZone: timezone,
                        day: 'numeric',
                        month: 'long',
                        hour: '2-digit',
                        minute: '2-digit',
                    }),
                })}
            </Note>
        </Shell>
    );
}

const styles = StyleSheet.create({
    white: { color: '#fff' },
    scale: { flexDirection: 'row', padding: 2, borderRadius: 10, backgroundColor: 'rgba(0, 0, 0, 0.2)' },
    degree: { minWidth: 36, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
    day: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 10,
        borderRadius: 10,
    },
});
