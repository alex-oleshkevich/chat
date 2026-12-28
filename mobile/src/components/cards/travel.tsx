import { PlaneIcon } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Cards } from '@/components/cards/types';
import { Button, Pill, Txt } from '@/components/ui';
import { locale, t, tn } from '@/lib/i18n';
import { capital, cash, clockIn, dayWords, duration } from '@/lib/numbers';
import { useColors } from '@/lib/theme';

import {
    Big,
    Head,
    Link,
    List,
    mapOf,
    Num,
    Part,
    Segments,
    Shell,
    Slide,
    Stars,
    styles as parts,
    useNow,
    visit,
} from './parts';

export function Trip({ title, days }: Cards['trip']) {
    const colors = useColors();
    const [chosen, setChosen] = useState(0);
    const day = days[chosen];

    return (
        <Shell>
            <Head title={title} note={tn(days.length, ':count day', ':count days')} />
            <View style={{ paddingHorizontal: 18, paddingBottom: 18, gap: 14 }}>
                {days.length > 1 && (
                    <Segments
                        label={t('Days')}
                        value={String(chosen)}
                        options={days.map(
                            (_, index) => [String(index), t('Day :number', { number: index + 1 })] as const,
                        )}
                        onChange={(index) => setChosen(Number(index))}
                    />
                )}
                <View>
                    <Txt weight="medium" accessibilityRole="header">
                        {day.title}
                    </Txt>
                    {day.date && (
                        <Txt size="small" tone="muted">
                            {capital(
                                new Date(`${day.date}T12:00`).toLocaleDateString(locale(), {
                                    weekday: 'long',
                                    day: 'numeric',
                                    month: 'long',
                                }),
                            )}
                        </Txt>
                    )}
                </View>
                <View>
                    {day.stops.map((stop, index) => {
                        const last = index === day.stops.length - 1;

                        return (
                            <View key={index} style={{ flexDirection: 'row', gap: 10 }}>
                                <Num size="small" tone="muted" style={{ width: 42, textAlign: 'right', paddingTop: 2 }}>
                                    {stop.time}
                                </Num>
                                <View style={{ alignItems: 'center' }}>
                                    <View style={[styles.stop, { backgroundColor: colors.brand }]} />
                                    {!last && <View style={{ width: 1, flex: 1, backgroundColor: colors.edge }} />}
                                </View>
                                <View style={{ flex: 1, paddingBottom: last ? 0 : 18, gap: 2 }}>
                                    <Txt weight="medium">{stop.name}</Txt>
                                    {stop.note && <Txt tone="muted">{stop.note}</Txt>}
                                    {stop.address && (
                                        <Link to={mapOf(`${stop.name}, ${stop.address}`)}>{stop.address}</Link>
                                    )}
                                </View>
                            </View>
                        );
                    })}
                </View>
            </View>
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
            <Head title={title} />
            {compares && (
                <View style={{ paddingHorizontal: 18, paddingBottom: 6 }}>
                    <Segments
                        label={t('Order')}
                        value={order}
                        options={[
                            ['given', t('Advised')],
                            ['rating', t('Best rated')],
                            ['price', t('Cheaper')],
                        ]}
                        onChange={setOrder}
                    />
                </View>
            )}
            <List items={sorted}>
                {(place) => (
                    <View style={{ paddingVertical: 13, gap: 3 }}>
                        <View style={[parts.row, { flexWrap: 'wrap', rowGap: 0 }]}>
                            <Txt weight="medium">{place.name}</Txt>
                            {place.rating !== null && <Stars rating={place.rating} />}
                            {place.price !== null && (
                                <Txt
                                    size="small"
                                    tone="muted"
                                    accessibilityLabel={t('Price :level of 4', { level: place.price })}
                                >
                                    {'$'.repeat(Math.max(1, Math.min(4, Math.round(place.price))))}
                                </Txt>
                            )}
                        </View>
                        <Txt size="small" tone="muted">
                            {[place.kind, place.hours].filter(Boolean).join(' · ')}
                        </Txt>
                        {place.note && <Txt>{place.note}</Txt>}
                        <Link to={mapOf(`${place.name}, ${place.address}`)}>{place.address}</Link>
                        {place.link && (
                            <Button
                                small
                                kind="plain"
                                style={{ alignSelf: 'flex-start', marginTop: 6 }}
                                onPress={() => visit(place.link ?? '')}
                            >
                                {t('Site')}
                            </Button>
                        )}
                    </View>
                )}
            </List>
        </Shell>
    );
}

export function Flights({ title, currency, flights }: Cards['flights']) {
    const colors = useColors();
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
            <Head title={title} />
            {flights.length > 1 && (
                <View style={{ paddingHorizontal: 18, paddingBottom: 4 }}>
                    <Segments
                        label={t('Order')}
                        value={order}
                        options={[
                            ['price', t('Cheaper')],
                            ['minutes', t('Faster')],
                            ['departs', t('Earlier')],
                        ]}
                        onChange={setOrder}
                    />
                </View>
            )}
            <List items={sorted}>
                {(flight) => (
                    <View style={{ paddingVertical: 14, gap: 2 }}>
                        <View style={[parts.row, { gap: 12 }]}>
                            <Big size={20}>{time(flight.departs)}</Big>
                            <View style={{ flex: 1, height: 1, backgroundColor: colors.edge }} />
                            <PlaneIcon size={16} color={colors.muted} style={{ transform: [{ rotate: '45deg' }] }} />
                            <View style={{ flex: 1, height: 1, backgroundColor: colors.edge }} />
                            <Big size={20}>
                                {time(flight.arrives)}
                                {nextDays(flight) > 0 && (
                                    <Txt size="tiny" tone="attn">
                                        {` +${nextDays(flight)}`}
                                    </Txt>
                                )}
                            </Big>
                        </View>
                        <View style={parts.between}>
                            <Txt size="small" tone="muted">
                                {flight.from}
                            </Txt>
                            <Txt size="small" tone="muted">
                                {`${duration(flight.minutes)}, ${
                                    flight.stops === 0 ? t('direct') : tn(flight.stops, ':count stop', ':count stops')
                                }`}
                            </Txt>
                            <Txt size="small" tone="muted">
                                {flight.to}
                            </Txt>
                        </View>
                        <View style={[parts.row, { marginTop: 6 }]}>
                            {flight.price !== null && <Num weight="bold">{cash(flight.price, currency)}</Num>}
                            {flights.length > 1 && flight.price !== null && flight.price === cheapest && (
                                <Pill tone="brand">{t('Cheapest')}</Pill>
                            )}
                            <View style={{ flex: 1 }} />
                            {flight.link ? (
                                <Link to={flight.link}>{`${flight.airline} ${flight.number}`}</Link>
                            ) : (
                                <Txt size="small" tone="muted">{`${flight.airline} ${flight.number}`}</Txt>
                            )}
                        </View>
                    </View>
                )}
            </List>
        </Shell>
    );
}

const HALF_HOUR = 1_800_000;

export function Clock({ title, cities }: Cards['clock']) {
    const colors = useColors();
    const now = useNow(10_000);
    const [shift, setShift] = useState(0);
    const at = shift === 0 ? now : Math.round(now / HALF_HOUR) * HALF_HOUR + shift * HALF_HOUR;
    const here = clockIn(now, Intl.DateTimeFormat().resolvedOptions().timeZone).day;
    const rows = cities.map((city) => {
        const { day, hour } = clockIn(at, city.timezone);

        return {
            ...city,
            hour,
            days: Math.round((Date.parse(day) - Date.parse(here)) / 86_400_000),
            works: hour >= 9 && hour < 18,
        };
    });

    return (
        <Shell>
            <Head title={title}>
                {rows.every((city) => city.works) && <Pill tone="brand">{t('Everyone is at work')}</Pill>}
            </Head>
            <List items={rows}>
                {({ name, timezone, hour, days, works }) => (
                    <View style={{ paddingVertical: 12, gap: 8 }}>
                        <View style={[parts.between, { alignItems: 'center' }]}>
                            <View style={{ flex: 1 }}>
                                <Txt weight="medium" numberOfLines={1}>
                                    {name}
                                </Txt>
                                <Txt size="small" tone="muted">
                                    {works ? t('Working hours') : hour >= 23 || hour < 7 ? t('Night') : t('Free time')}
                                    {days !== 0 && `, ${dayWords(days).toLowerCase()}`}
                                </Txt>
                            </View>
                            <Big size={24}>
                                {new Date(at).toLocaleTimeString(locale(), {
                                    timeZone: timezone,
                                    hour: '2-digit',
                                    minute: '2-digit',
                                })}
                            </Big>
                        </View>
                        <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.fill }}>
                            <View style={[styles.work, { backgroundColor: colors.mark }]} />
                            <View
                                style={[
                                    styles.hand,
                                    {
                                        left: `${(hour / 24) * 100}%`,
                                        borderColor: colors.card,
                                        backgroundColor: works ? colors.brand : colors.muted,
                                    },
                                ]}
                            />
                        </View>
                    </View>
                )}
            </List>
            <Part line style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 14 }}>
                <View style={{ flex: 1 }}>
                    <Slide
                        label={t('Look ahead')}
                        shown={shift === 0 ? t('Now') : `+${duration(shift * 30)}`}
                        value={shift}
                        min={0}
                        max={48}
                        step={1}
                        onChange={setShift}
                    />
                </View>
                <Button small kind="plain" disabled={shift === 0} onPress={() => setShift(0)}>
                    {t('Now')}
                </Button>
            </Part>
        </Shell>
    );
}

const styles = StyleSheet.create({
    stop: { width: 10, height: 10, marginTop: 7, marginBottom: 6, borderRadius: 5 },
    work: { position: 'absolute', left: '37.5%', width: '37.5%', height: 6, borderRadius: 3 },
    hand: {
        position: 'absolute',
        top: -4,
        width: 14,
        height: 14,
        marginLeft: -7,
        borderRadius: 7,
        borderWidth: 2,
    },
});
