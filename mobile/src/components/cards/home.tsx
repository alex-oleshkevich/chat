import { createAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import {
    CalendarPlusIcon,
    MapPinIcon,
    PauseIcon,
    PlayIcon,
    RotateCcwIcon,
    SkipForwardIcon,
    TimerIcon,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Cards } from '@/components/cards/types';
import { Button, IconButton, Txt } from '@/components/ui';
import { locale, t, tn } from '@/lib/i18n';
import { capital, clockText, duration, num } from '@/lib/numbers';
import { useColors, useSeries } from '@/lib/theme';

import {
    Big,
    Dot,
    Head,
    Link,
    List,
    mapOf,
    Note,
    Num,
    Part,
    Ring,
    Shell,
    Stepper,
    styles as parts,
    Tick,
    useCardState,
    useNow,
    visit,
} from './parts';

function ring() {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    const bell = createAudioPlayer(require('../../../assets/bell.wav') as number);
    bell.play();
    setTimeout(() => bell.remove(), 2500);
}

/** Counts down to a moment and rings once, but not for a moment that passed while the app was closed. */
function useAlarm(until: number | null, onEnd: () => void) {
    const now = useNow(200, until !== null);
    const over = until !== null && now >= until;
    const end = useRef(onEnd);
    useEffect(() => {
        end.current = onEnd;
    });

    useEffect(() => {
        if (over && until !== null) {
            if (Date.now() - until < 3000) {
                ring();
            }
            end.current();
        }
    }, [over, until]);

    return until === null ? null : Math.max(0, (until - now) / 1000);
}

function StepTimer({ minutes }: { minutes: number }) {
    const colors = useColors();
    const [until, setUntil] = useState<number | null>(null);
    const left = useAlarm(until, () => setUntil(null));
    const tone = left === null ? 'text' : 'brand';

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={
                left === null ? t('Start a timer for :time', { time: duration(minutes) }) : t('Stop the timer')
            }
            hitSlop={4}
            style={[styles.stepTimer, { backgroundColor: left === null ? colors.fill : colors.brandSoft }]}
            onPress={() => setUntil(left === null ? Date.now() + minutes * 60_000 : null)}
        >
            <TimerIcon size={15} color={colors[tone]} />
            <Num size="small" weight="medium" tone={tone}>
                {left === null ? duration(minutes) : clockText(left)}
            </Num>
        </Pressable>
    );
}

const toggle = (list: number[], item: number) =>
    list.includes(item) ? list.filter((one) => one !== item) : [...list, item];

export function Recipe({ title, portions, minutes, ingredients, steps, note }: Cards['recipe']) {
    const colors = useColors();
    const [cooked, setCooked] = useCardState<{ portions: number; have: number[]; done: number[] }>({
        portions,
        have: [],
        done: [],
    });

    return (
        <Shell>
            <Head title={title} note={duration(minutes)}>
                <Stepper
                    label={t('Portions')}
                    value={cooked.portions}
                    onChange={(value) => setCooked({ ...cooked, portions: value })}
                >
                    {tn(cooked.portions, ':count portion', ':count portions')}
                </Stepper>
            </Head>
            <Txt weight="medium" style={{ paddingHorizontal: 18 }}>
                {t('What you need')}
            </Txt>
            <List items={ingredients}>
                {(item, index) => (
                    <Tick
                        done={cooked.have.includes(index)}
                        onChange={() => setCooked({ ...cooked, have: toggle(cooked.have, index) })}
                    >
                        <View style={parts.between}>
                            <Txt style={{ flexShrink: 1 }}>{item.name}</Txt>
                            <Num tone="muted">
                                {[item.amount !== null && num((item.amount * cooked.portions) / portions), item.unit]
                                    .filter(Boolean)
                                    .join(' ')}
                            </Num>
                        </View>
                    </Tick>
                )}
            </List>
            <Part style={{ gap: 12, paddingBottom: 18 }}>
                <Txt weight="medium">{t('How to cook')}</Txt>
                {steps.map((step, index) => {
                    const done = cooked.done.includes(index);

                    return (
                        <View key={index} style={{ flexDirection: 'row', gap: 12 }}>
                            <Pressable
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: done }}
                                accessibilityLabel={t('Step :number is done', { number: index + 1 })}
                                hitSlop={8}
                                style={[styles.number, { backgroundColor: done ? colors.brand : colors.fill }]}
                                onPress={() => setCooked({ ...cooked, done: toggle(cooked.done, index) })}
                            >
                                <Num size="small" weight="medium" tone={done ? 'onBrand' : 'text'}>
                                    {index + 1}
                                </Num>
                            </Pressable>
                            <View style={{ flex: 1, paddingTop: 3, gap: 6 }}>
                                <Txt tone={done ? 'muted' : 'text'}>{step.text}</Txt>
                                {step.minutes !== null && step.minutes > 0 && <StepTimer minutes={step.minutes} />}
                            </View>
                        </View>
                    );
                })}
            </Part>
            {note && <Note>{note}</Note>}
        </Shell>
    );
}

interface Ticking {
    /** Which phase of all the repeats. */
    at: number;
    left: number;
    until: number | null;
}

export function Timer({ title, phases, repeat }: Cards['timer']) {
    const colors = useColors();
    const all = Array.from({ length: repeat }, () => phases).flat();
    const fresh = { at: 0, left: all[0].seconds, until: null };
    const [state, setState] = useCardState<Ticking>(fresh);
    const phase = all[state.at];
    const over = state.at === all.length - 1 && state.left === 0;

    function go(at: number, running: boolean) {
        const next = all[at];
        setState(
            next
                ? { at, left: next.seconds, until: running ? Date.now() + next.seconds * 1000 : null }
                : { at: all.length - 1, left: 0, until: null },
        );
    }

    const left = useAlarm(state.until, () => go(state.at + 1, true)) ?? state.left;
    const runs = state.until !== null;

    function press() {
        if (over) {
            go(0, true);
        } else {
            setState({ ...state, left, until: runs ? null : Date.now() + left * 1000 });
        }
    }

    return (
        <Shell>
            <Head
                title={title}
                note={
                    repeat > 1 &&
                    t('Round :number of :total', { number: Math.floor(state.at / phases.length) + 1, total: repeat })
                }
            />
            <View style={{ alignItems: 'center', gap: 18, paddingHorizontal: 18, paddingBottom: 20 }}>
                <Ring size={200} thickness={10} parts={[{ share: left / phase.seconds, color: colors.brand }]}>
                    <Big size={46} accessibilityRole="timer">
                        {clockText(left)}
                    </Big>
                    <Txt size="small" tone="muted" numberOfLines={1} style={{ maxWidth: 140 }}>
                        {over ? t('Time is up') : phase.name}
                    </Txt>
                </Ring>
                <View style={parts.row}>
                    <IconButton
                        icon={RotateCcwIcon}
                        label={t('From the start')}
                        style={{ backgroundColor: colors.fill }}
                        onPress={() => setState(fresh)}
                    />
                    <Button icon={runs ? PauseIcon : PlayIcon} style={{ minWidth: 130 }} onPress={press}>
                        {runs ? t('Pause') : t('Start the timer')}
                    </Button>
                    {all.length > 1 ? (
                        <IconButton
                            icon={SkipForwardIcon}
                            label={t('Next')}
                            disabled={over}
                            style={{ backgroundColor: colors.fill }}
                            onPress={() => go(state.at + 1, runs)}
                        />
                    ) : (
                        <Button
                            small
                            kind="plain"
                            accessibilityLabel={t('One more minute')}
                            onPress={() =>
                                setState({
                                    ...state,
                                    left: left + 60,
                                    until: runs ? Date.now() + (left + 60) * 1000 : null,
                                })
                            }
                        >
                            +1:00
                        </Button>
                    )}
                </View>
                {phases.length > 1 && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8 }}>
                        {phases.map((one, index) => {
                            const on = index === state.at % phases.length;

                            return (
                                <View
                                    key={index}
                                    style={[styles.phase, { backgroundColor: on ? colors.brandSoft : colors.fill }]}
                                >
                                    <Num size="small" tone={on ? 'brand' : 'muted'}>
                                        {`${one.name} ${clockText(one.seconds)}`}
                                    </Num>
                                </View>
                            );
                        })}
                    </View>
                )}
            </View>
        </Shell>
    );
}

export function Checklist({ title, groups }: Cards['checklist']) {
    const colors = useColors();
    const [done, setDone] = useCardState<string[]>([]);
    const total = groups.reduce((sum, group) => sum + group.items.length, 0);

    return (
        <Shell>
            <Head title={title}>
                <View style={parts.row}>
                    <Num size="small" tone="muted">
                        {t(':number of :total', { number: done.length, total })}
                    </Num>
                    <Ring size={24} thickness={4} parts={[{ share: done.length / total, color: colors.brand }]} />
                </View>
            </Head>
            {groups.map((group, place) => (
                <View key={place}>
                    {group.name && (
                        <Txt weight="medium" style={{ paddingHorizontal: 18, paddingTop: 6 }}>
                            {group.name}
                        </Txt>
                    )}
                    <List items={group.items}>
                        {(item, index) => {
                            const key = `${place}.${index}`;
                            const on = done.includes(key);

                            return (
                                <Tick
                                    done={on}
                                    onChange={() => setDone(on ? done.filter((one) => one !== key) : [...done, key])}
                                >
                                    <Txt style={on && { textDecorationLine: 'line-through' }}>{item}</Txt>
                                </Tick>
                            );
                        }}
                    </List>
                </View>
            ))}
            {done.length > 0 && (
                <Part line>
                    <Button small kind="plain" style={{ alignSelf: 'flex-start' }} onPress={() => setDone([])}>
                        {t('Clear the ticks')}
                    </Button>
                </Part>
            )}
        </Shell>
    );
}

export function Countdown({ title, date, note }: Cards['countdown']) {
    const colors = useColors();
    const now = useNow(1000);
    const moment = new Date(date);
    const left = Math.max(0, Math.floor((moment.getTime() - now) / 1000));
    const [days, hours, minutes] = [
        Math.floor(left / 86_400),
        Math.floor(left / 3600) % 24,
        Math.floor(left / 60) % 60,
    ];
    const cells = [
        [days, tn(days, 'day', 'days')],
        [hours, tn(hours, 'hour', 'hours')],
        [minutes, tn(minutes, 'minute', 'minutes')],
        [left % 60, tn(left % 60, 'second', 'seconds')],
    ] as const;

    return (
        <Shell>
            <Head
                title={title}
                note={capital(
                    moment.toLocaleString(locale(), {
                        weekday: 'long',
                        day: 'numeric',
                        month: 'long',
                        hour: '2-digit',
                        minute: '2-digit',
                    }),
                )}
            />
            {left === 0 ? (
                <Big size={26} style={{ paddingHorizontal: 18, paddingBottom: 20 }}>
                    {t('The time has come')}
                </Big>
            ) : (
                <View accessibilityRole="timer" style={{ flexDirection: 'row', padding: 10, paddingBottom: 18 }}>
                    {cells.map(([value, name], index) => (
                        <View
                            key={index}
                            style={[
                                { flex: 1, alignItems: 'center' },
                                index > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
                            ]}
                        >
                            <Big>{index === 0 ? num(value, 0) : String(value).padStart(2, '0')}</Big>
                            <Txt size="small" tone="muted" numberOfLines={1}>
                                {name}
                            </Txt>
                        </View>
                    ))}
                </View>
            )}
            {note && <Note>{note}</Note>}
        </Shell>
    );
}

const plainDate = (date: Date) => date.toISOString().replace(/[-:]|\.\d+/g, '');

export function Event(event: Cards['event']) {
    const colors = useColors();
    const [start, end] = [new Date(event.start), new Date(event.end)];
    const time = (date: Date) => date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    const day = (date: Date) => date.toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
    const same = start.toDateString() === end.toDateString();
    const google = Object.entries({
        action: 'TEMPLATE',
        text: event.title,
        dates: `${plainDate(start)}/${plainDate(end)}`,
        location: event.place ?? '',
        details: event.note ?? '',
    })
        .map(([name, value]) => `${name}=${encodeURIComponent(value)}`)
        .join('&');

    return (
        <Shell>
            <View style={{ flexDirection: 'row', gap: 14, padding: 18 }}>
                <View style={[styles.leaf, { borderColor: colors.line }]}>
                    <View style={{ paddingVertical: 3, alignItems: 'center', backgroundColor: colors.bad }}>
                        <Txt size="small" weight="medium" tone="background">
                            {capital(start.toLocaleDateString(locale(), { month: 'short' }).replace('.', ''))}
                        </Txt>
                    </View>
                    <Big size={28} style={{ textAlign: 'center', paddingVertical: 4 }}>
                        {start.getDate()}
                    </Big>
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                    <Txt weight="bold" accessibilityRole="header">
                        {event.title}
                    </Txt>
                    <Txt>
                        {same
                            ? `${capital(start.toLocaleDateString(locale(), { weekday: 'long' }))}, ${time(start)} – ${time(end)}`
                            : `${capital(day(start))}, ${time(start)} – ${day(end)}, ${time(end)}`}
                    </Txt>
                    {event.place && (
                        <View style={[parts.row, { gap: 6, alignItems: 'flex-start' }]}>
                            <MapPinIcon size={16} color={colors.brand} style={{ marginTop: 3 }} />
                            <Link size="body" to={mapOf(event.place)} style={{ flex: 1 }}>
                                {event.place}
                            </Link>
                        </View>
                    )}
                    {event.note && (
                        <Txt tone="muted" style={{ marginTop: 4 }}>
                            {event.note}
                        </Txt>
                    )}
                </View>
            </View>
            <Part line>
                <Button
                    small
                    icon={CalendarPlusIcon}
                    style={{ alignSelf: 'flex-start' }}
                    onPress={() => visit(`https://calendar.google.com/calendar/render?${google}`)}
                >
                    {t('Add to the calendar')}
                </Button>
            </Part>
        </Shell>
    );
}

export function Nutrition({ title, portions: given, calories, items, protein, fat, carbs }: Cards['nutrition']) {
    const series = useSeries();
    const [portions, setPortions] = useState(Math.round(given));
    const shares = [
        { name: t('Protein'), grams: protein, calories: protein * 4, color: series[0] },
        { name: t('Fat'), grams: fat, calories: fat * 9, color: series[3] },
        { name: t('Carbs'), grams: carbs, calories: carbs * 4, color: series[2] },
    ];
    const all = shares.reduce((sum, part) => sum + part.calories, 0) || 1;

    return (
        <Shell>
            <Head title={title}>
                <Stepper label={t('Portions')} value={portions} onChange={setPortions}>
                    {tn(portions, ':count portion', ':count portions')}
                </Stepper>
            </Head>
            <View style={styles.wrap}>
                <Ring size={128} parts={shares.map((part) => ({ share: part.calories / all, color: part.color }))}>
                    <Big size={28}>{num(calories * portions, 0)}</Big>
                    <Txt size="small" tone="muted">
                        {t('kcal')}
                    </Txt>
                </Ring>
                <View style={{ flexGrow: 1, flexBasis: 170 }}>
                    {shares.map((part) => (
                        <View key={part.name} style={[parts.row, { paddingVertical: 7 }]}>
                            <Dot color={part.color} />
                            <Txt style={{ flex: 1 }}>{part.name}</Txt>
                            <Num weight="medium">{t(':count g', { count: num(part.grams * portions, 0) })}</Num>
                            <Num tone="muted" style={{ width: 42, textAlign: 'right' }}>
                                {`${num((part.calories / all) * 100, 0)}%`}
                            </Num>
                        </View>
                    ))}
                </View>
            </View>
            {items.length > 0 && (
                <Part line>
                    {items.map((item, index) => (
                        <View key={index} style={[parts.between, { paddingVertical: 5 }]}>
                            <Txt style={{ flexShrink: 1 }}>{item.name}</Txt>
                            <Num tone="muted">{`${num(item.calories * portions, 0)} ${t('kcal')}`}</Num>
                        </View>
                    ))}
                </Part>
            )}
        </Shell>
    );
}

export function Workout({ title, exercises }: Cards['workout']) {
    const colors = useColors();
    const [done, setDone] = useCardState<Record<number, number>>({});
    const [rest, setRest] = useState<{ until: number; whole: number } | null>(null);
    const left = useAlarm(rest?.until ?? null, () => setRest(null));
    const total = exercises.reduce((sum, exercise) => sum + exercise.sets, 0);
    const ready = Object.values(done).reduce((sum, sets) => sum + sets, 0);

    function mark(index: number, set: number) {
        const known = done[index] ?? 0;
        const next = set < known ? set : set + 1;
        setDone({ ...done, [index]: next });
        const { rest: seconds, sets } = exercises[index];
        setRest(
            next > known && seconds > 0 && next < sets ? { until: Date.now() + seconds * 1000, whole: seconds } : null,
        );
    }

    return (
        <Shell>
            <Head title={title}>
                <View style={parts.row}>
                    <Num size="small" tone="muted">
                        {t(':number of :total sets', { number: ready, total })}
                    </Num>
                    <Ring size={24} thickness={4} parts={[{ share: ready / total, color: colors.brand }]} />
                </View>
            </Head>
            <List items={exercises}>
                {(exercise, index) => (
                    <View style={[styles.wrap, { paddingHorizontal: 0, paddingVertical: 12, rowGap: 8 }]}>
                        <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 140 }}>
                            <Txt weight="medium">{exercise.name}</Txt>
                            <Txt size="small" tone="muted">
                                {[exercise.reps, exercise.weight].filter(Boolean).join(' · ')}
                            </Txt>
                        </View>
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
                            {Array.from({ length: exercise.sets }, (_, set) => {
                                const on = set < (done[index] ?? 0);

                                return (
                                    <Pressable
                                        key={set}
                                        accessibilityRole="button"
                                        accessibilityState={{ selected: on }}
                                        accessibilityLabel={`${exercise.name}. ${t('Set :number', { number: set + 1 })}`}
                                        style={[styles.set, { backgroundColor: on ? colors.brand : colors.fill }]}
                                        onPress={() => mark(index, set)}
                                    >
                                        <Num weight="medium" tone={on ? 'onBrand' : 'text'}>
                                            {set + 1}
                                        </Num>
                                    </Pressable>
                                );
                            })}
                        </View>
                    </View>
                )}
            </List>
            {left !== null && rest && (
                <Part line style={[parts.row, { backgroundColor: colors.brandSoft }]}>
                    <Ring size={28} thickness={4} parts={[{ share: left / rest.whole, color: colors.brand }]} />
                    <Txt style={{ flex: 1 }}>{t('Rest')}</Txt>
                    <Num weight="bold" accessibilityRole="timer">
                        {clockText(left)}
                    </Num>
                    <Button small kind="plain" onPress={() => setRest(null)}>
                        {t('Skip')}
                    </Button>
                </Part>
            )}
        </Shell>
    );
}

const styles = StyleSheet.create({
    stepTimer: {
        height: 34,
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 6,
        paddingHorizontal: 11,
        borderRadius: 10,
    },
    number: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    phase: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 9 },
    leaf: {
        width: 62,
        alignSelf: 'flex-start',
        borderRadius: 14,
        overflow: 'hidden',
        borderWidth: StyleSheet.hairlineWidth,
    },
    wrap: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        columnGap: 24,
        rowGap: 14,
        paddingHorizontal: 18,
        paddingBottom: 18,
    },
    set: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
