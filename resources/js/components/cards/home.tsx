import {
    CalendarPlusIcon,
    ClockIcon,
    MapPinIcon,
    PauseIcon,
    PlayIcon,
    RotateCcwIcon,
    SkipForwardIcon,
    TimerIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { locale, t, tn } from '@/lib/i18n';
import { cn } from 'cn';

import { clockText, duration, Head, mapOf, num, Ring, Shell, Stepper, Tick, useKept, useNow } from './parts';
import type { Cards } from './types';

function ring() {
    const context = new AudioContext();
    [0, 0.22, 0.44].forEach((after) => {
        const tone = context.createOscillator();
        const volume = context.createGain();
        const start = context.currentTime + after;
        tone.frequency.value = 880;
        volume.gain.setValueAtTime(0.0001, start);
        volume.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
        volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.18);
        tone.connect(volume).connect(context.destination);
        tone.start(start);
        tone.stop(start + 0.2);
    });
    setTimeout(() => void context.close(), 1200);
}

/** Counts down to a moment and rings once, but not for a moment that passed while the page was closed. */
function useAlarm(until: number | null, onEnd: () => void) {
    const now = useNow(200, until !== null);
    const over = until !== null && now >= until;
    const end = useRef(onEnd);
    end.current = onEnd;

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
    const [until, setUntil] = useState<number | null>(null);
    const left = useAlarm(until, () => setUntil(null));

    return (
        <button
            type="button"
            aria-label={left === null ? t('Start a timer for :time', { time: duration(minutes) }) : t('Stop the timer')}
            className={cn(
                'mt-1.5 inline-flex h-7 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium tabular-nums pointer-coarse:h-10',
                left === null ? 'bg-accent hover:bg-hover' : 'bg-brand-soft text-brand',
            )}
            onClick={() => setUntil(left === null ? Date.now() + minutes * 60_000 : null)}
        >
            <TimerIcon className="size-3.5" />
            {left === null ? duration(minutes) : clockText(left)}
        </button>
    );
}

interface Cooked {
    portions: number;
    have: number[];
    done: number[];
}

const toggle = (list: number[], item: number) =>
    list.includes(item) ? list.filter((one) => one !== item) : [...list, item];

export function Recipe({ title, portions, minutes, ingredients, steps, note }: Cards['recipe']) {
    const [cooked, setCooked] = useKept<Cooked>({ portions, have: [], done: [] });

    return (
        <Shell>
            <Head
                title={title}
                note={
                    <span className="inline-flex items-center gap-1.5">
                        <ClockIcon className="size-3.5" />
                        {duration(minutes)}
                    </span>
                }
            >
                <Stepper
                    label={t('Portions')}
                    value={cooked.portions}
                    onChange={(value) => setCooked({ ...cooked, portions: value })}
                >
                    {tn(cooked.portions, ':count portion', ':count portions')}
                </Stepper>
            </Head>
            <div className="grid gap-x-8 px-5 pb-4 @lg:grid-cols-[2fr_3fr]">
                <section>
                    <h3 className="mt-1 mb-1 font-medium">{t('What you need')}</h3>
                    <ul className="divide-y">
                        {ingredients.map((item, index) => (
                            <li key={index}>
                                <Tick
                                    done={cooked.have.includes(index)}
                                    onChange={() => setCooked({ ...cooked, have: toggle(cooked.have, index) })}
                                >
                                    <span className="flex justify-between gap-3">
                                        <span className="min-w-0 wrap-anywhere">{item.name}</span>
                                        <span className="shrink-0 text-muted-foreground tabular-nums">
                                            {item.amount !== null && num((item.amount * cooked.portions) / portions)}{' '}
                                            {item.unit}
                                        </span>
                                    </span>
                                </Tick>
                            </li>
                        ))}
                    </ul>
                </section>
                <section className="max-@lg:mt-4">
                    <h3 className="mt-1 mb-2 font-medium">{t('How to cook')}</h3>
                    <ol className="flex flex-col gap-3">
                        {steps.map((step, index) => {
                            const done = cooked.done.includes(index);

                            return (
                                <li key={index} className="flex gap-3">
                                    <button
                                        type="button"
                                        aria-pressed={done}
                                        aria-label={t('Step :number is done', { number: index + 1 })}
                                        className={cn(
                                            'grid size-6 shrink-0 place-items-center rounded-full text-[13px] font-medium tabular-nums pointer-coarse:size-9',
                                            done ? 'bg-brand text-brand-foreground' : 'bg-accent hover:bg-hover',
                                        )}
                                        onClick={() => setCooked({ ...cooked, done: toggle(cooked.done, index) })}
                                    >
                                        {index + 1}
                                    </button>
                                    <div className={cn('min-w-0 pt-0.5', done && 'text-muted-foreground')}>
                                        <p>{step.text}</p>
                                        {step.minutes !== null && step.minutes > 0 && (
                                            <StepTimer minutes={step.minutes} />
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                </section>
            </div>
            {note && <p className="border-t px-5 py-3 text-muted-foreground">{note}</p>}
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
    const all = Array.from({ length: repeat }, () => phases).flat();
    const fresh = { at: 0, left: all[0].seconds, until: null };
    const [state, setState] = useKept<Ticking>(fresh);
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
                    repeat > 1
                        ? t('Round :number of :total', {
                              number: Math.floor(state.at / phases.length) + 1,
                              total: repeat,
                          })
                        : undefined
                }
            />
            <div className="flex flex-col items-center gap-5 px-5 pb-6">
                <Ring size={208} thickness={10} parts={[{ share: left / phase.seconds, color: 'var(--brand)' }]}>
                    <span role="timer" className="text-5xl font-semibold tracking-tighter tabular-nums">
                        {clockText(left)}
                    </span>
                    <span className="mt-1 max-w-36 truncate text-muted-foreground">
                        {over ? t('Time is up') : phase.name}
                    </span>
                </Ring>
                <div className="flex items-center gap-2">
                    <IconButton
                        label={t('From the start')}
                        size="icon"
                        variant="secondary"
                        onClick={() => setState(fresh)}
                    >
                        <RotateCcwIcon />
                    </IconButton>
                    <Button size="lg" className="min-w-32" onClick={press}>
                        {runs ? <PauseIcon /> : <PlayIcon />}
                        {runs ? t('Pause') : t('Start the timer')}
                    </Button>
                    {all.length > 1 ? (
                        <IconButton
                            label={t('Next')}
                            size="icon"
                            variant="secondary"
                            disabled={over}
                            onClick={() => go(state.at + 1, runs)}
                        >
                            <SkipForwardIcon />
                        </IconButton>
                    ) : (
                        <Button
                            variant="secondary"
                            aria-label={t('One more minute')}
                            className="tabular-nums"
                            onClick={() =>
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
                </div>
                {phases.length > 1 && (
                    <ol className="flex w-full flex-wrap justify-center gap-2">
                        {phases.map((one, index) => (
                            <li
                                key={index}
                                className={cn(
                                    'rounded-lg bg-muted px-2.5 py-1 text-[13px] text-muted-foreground tabular-nums',
                                    index === state.at % phases.length && 'bg-brand-soft font-medium text-brand',
                                )}
                            >
                                {one.name} {clockText(one.seconds)}
                            </li>
                        ))}
                    </ol>
                )}
            </div>
        </Shell>
    );
}

export function Checklist({ title, groups }: Cards['checklist']) {
    const [done, setDone] = useKept<string[]>([]);
    const total = groups.reduce((sum, group) => sum + group.items.length, 0);

    return (
        <Shell>
            <Head title={title}>
                <span className="flex h-7 items-center gap-2.5 text-muted-foreground tabular-nums">
                    {t(':number of :total', { number: done.length, total })}
                    <Ring size={24} thickness={4} parts={[{ share: done.length / total, color: 'var(--brand)' }]} />
                </span>
            </Head>
            <div className="px-5 pb-3">
                {groups.map((group, place) => (
                    <section key={place} className="mb-2">
                        {group.name && <h3 className="mt-2 mb-0.5 font-medium">{group.name}</h3>}
                        <ul className="divide-y">
                            {group.items.map((item, index) => {
                                const key = `${place}.${index}`;

                                return (
                                    <li key={key}>
                                        <Tick
                                            done={done.includes(key)}
                                            onChange={(on) =>
                                                setDone(on ? [...done, key] : done.filter((one) => one !== key))
                                            }
                                        >
                                            {item}
                                        </Tick>
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                ))}
            </div>
            {done.length > 0 && (
                <footer className="border-t px-3 py-2">
                    <Button variant="ghost" size="sm" onClick={() => setDone([])}>
                        {t('Clear the ticks')}
                    </Button>
                </footer>
            )}
        </Shell>
    );
}

const longDate = (date: Date) =>
    date.toLocaleString(locale(), {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        hour: '2-digit',
        minute: '2-digit',
    });

export function Countdown({ title, date, note }: Cards['countdown']) {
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
            <Head title={title} note={<span className="first-letter:uppercase">{longDate(moment)}</span>} />
            {left === 0 ? (
                <p className="px-5 pb-6 text-3xl font-semibold tracking-tight">{t('The time has come')}</p>
            ) : (
                <div role="timer" className="grid grid-cols-4 divide-x px-3 pb-5">
                    {cells.map(([value, name], index) => (
                        <div key={index} className="px-2 text-center">
                            <p className="text-4xl font-semibold tracking-tighter tabular-nums @md:text-5xl">
                                {index === 0 ? num(value, 0) : String(value).padStart(2, '0')}
                            </p>
                            <p className="mt-1 text-[13px] text-muted-foreground">{name}</p>
                        </div>
                    ))}
                </div>
            )}
            {note && <p className="border-t px-5 py-3 text-muted-foreground">{note}</p>}
        </Shell>
    );
}

const plainDate = (date: Date) => date.toISOString().replace(/[-:]|\.\d+/g, '');
const calendarText = (text: string) => text.replace(/[\\;,]/g, '\\$&').replaceAll('\n', '\\n');

function calendarFile({ title, start, end, place, note }: Cards['event']) {
    const lines = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Chat//Card//EN',
        'BEGIN:VEVENT',
        `UID:${crypto.randomUUID()}`,
        `DTSTAMP:${plainDate(new Date())}`,
        `DTSTART:${plainDate(new Date(start))}`,
        `DTEND:${plainDate(new Date(end))}`,
        `SUMMARY:${calendarText(title)}`,
        ...(place ? [`LOCATION:${calendarText(place)}`] : []),
        ...(note ? [`DESCRIPTION:${calendarText(note)}`] : []),
        'END:VEVENT',
        'END:VCALENDAR',
    ];
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
    link.download = `${title}.ics`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function Event(event: Cards['event']) {
    const [start, end] = [new Date(event.start), new Date(event.end)];
    const format = new Intl.DateTimeFormat(locale(), { hour: '2-digit', minute: '2-digit' });
    const google = new URLSearchParams({
        action: 'TEMPLATE',
        text: event.title,
        dates: `${plainDate(start)}/${plainDate(end)}`,
        location: event.place ?? '',
        details: event.note ?? '',
    });

    return (
        <Shell>
            <div className="flex gap-4 p-5">
                <div className="w-16 shrink-0 self-start overflow-hidden rounded-xl text-center shadow-lift">
                    <p className="bg-destructive py-1 text-[13px] font-medium text-white first-letter:uppercase dark:text-background">
                        {start.toLocaleDateString(locale(), { month: 'short' }).replace('.', '')}
                    </p>
                    <p className="py-1.5 text-3xl font-semibold tracking-tight tabular-nums">{start.getDate()}</p>
                </div>
                <div className="min-w-0 flex-1">
                    <h2 className="text-base leading-snug font-semibold tracking-tight wrap-anywhere">{event.title}</h2>
                    <p className="mt-1 first-letter:uppercase">
                        {start.toLocaleDateString(locale(), { weekday: 'long' })}, {format.formatRange(start, end)}
                    </p>
                    {event.place && (
                        <a
                            href={mapOf(event.place)}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-1 flex items-start gap-1.5 text-brand hover:underline"
                        >
                            <MapPinIcon className="mt-0.5 size-4 shrink-0" />
                            {event.place}
                        </a>
                    )}
                    {event.note && <p className="mt-2 text-muted-foreground">{event.note}</p>}
                </div>
            </div>
            <footer className="flex flex-wrap gap-2 border-t px-5 py-3">
                <Button size="sm" onClick={() => calendarFile(event)}>
                    <CalendarPlusIcon />
                    {t('Add to the calendar')}
                </Button>
                <Button
                    size="sm"
                    variant="outline"
                    nativeButton={false}
                    render={
                        <a
                            href={`https://calendar.google.com/calendar/render?${google.toString()}`}
                            target="_blank"
                            rel="noreferrer"
                        />
                    }
                >
                    Google Calendar
                </Button>
            </footer>
        </Shell>
    );
}

export function Nutrition({ title, portions: given, calories, items, ...one }: Cards['nutrition']) {
    const [portions, setPortions] = useState(Math.round(given));
    const parts = [
        { name: t('Protein'), grams: one.protein, calories: one.protein * 4, color: 'var(--series-1)' },
        { name: t('Fat'), grams: one.fat, calories: one.fat * 9, color: 'var(--series-4)' },
        { name: t('Carbs'), grams: one.carbs, calories: one.carbs * 4, color: 'var(--series-3)' },
    ];
    const all = parts.reduce((sum, part) => sum + part.calories, 0) || 1;

    return (
        <Shell>
            <Head title={title}>
                <Stepper label={t('Portions')} value={portions} onChange={setPortions}>
                    {tn(portions, ':count portion', ':count portions')}
                </Stepper>
            </Head>
            <div className="flex flex-wrap items-center gap-x-8 gap-y-4 px-5 pb-5">
                <Ring size={136} parts={parts.map((part) => ({ share: part.calories / all, color: part.color }))}>
                    <span className="text-3xl font-semibold tracking-tight tabular-nums">
                        {num(calories * portions, 0)}
                    </span>
                    <span className="text-[13px] text-muted-foreground">{t('kcal')}</span>
                </Ring>
                <dl className="min-w-44 flex-1">
                    {parts.map((part) => (
                        <div key={part.name} className="flex items-center gap-2.5 border-b py-2 last:border-0">
                            <dt className="flex flex-1 items-center gap-2.5">
                                <i className="size-2.5 rounded-full" style={{ background: part.color }} />
                                {part.name}
                            </dt>
                            <dd className="font-medium tabular-nums">
                                {t(':count g', { count: num(part.grams * portions, 0) })}
                            </dd>
                            <dd className="w-10 text-end text-muted-foreground tabular-nums">
                                {num((part.calories / all) * 100, 0)}%
                            </dd>
                        </div>
                    ))}
                </dl>
            </div>
            {items.length > 0 && (
                <ul className="border-t px-5 py-2.5">
                    {items.map((item, index) => (
                        <li key={index} className="flex justify-between gap-4 py-1.5">
                            <span>{item.name}</span>
                            <span className="text-muted-foreground tabular-nums">
                                {num(item.calories * portions, 0)} {t('kcal')}
                            </span>
                        </li>
                    ))}
                </ul>
            )}
        </Shell>
    );
}

export function Workout({ title, exercises }: Cards['workout']) {
    const [done, setDone] = useKept<Record<number, number>>({});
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
                <span className="flex h-7 items-center gap-2.5 text-muted-foreground tabular-nums">
                    {t(':number of :total sets', { number: ready, total })}
                    <Ring size={24} thickness={4} parts={[{ share: ready / total, color: 'var(--brand)' }]} />
                </span>
            </Head>
            <ol className="divide-y px-5 pb-2">
                {exercises.map((exercise, index) => (
                    <li key={index} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                        <div className="min-w-36 flex-1">
                            <p className="font-medium">{exercise.name}</p>
                            <p className="text-[13px] text-muted-foreground">
                                {[exercise.reps, exercise.weight].filter(Boolean).join(' · ')}
                            </p>
                        </div>
                        <div role="group" aria-label={exercise.name} className="flex flex-wrap gap-1.5">
                            {Array.from({ length: exercise.sets }, (_, set) => {
                                const on = set < (done[index] ?? 0);

                                return (
                                    <button
                                        key={set}
                                        type="button"
                                        aria-pressed={on}
                                        aria-label={t('Set :number', { number: set + 1 })}
                                        className={cn(
                                            'grid size-9 place-items-center rounded-full font-medium tabular-nums transition-colors pointer-coarse:size-11',
                                            on ? 'bg-brand text-brand-foreground' : 'bg-accent hover:bg-hover',
                                        )}
                                        onClick={() => mark(index, set)}
                                    >
                                        {set + 1}
                                    </button>
                                );
                            })}
                        </div>
                    </li>
                ))}
            </ol>
            {left !== null && rest && (
                <footer className="flex items-center gap-3 border-t bg-brand-soft px-5 py-3">
                    <Ring size={28} thickness={4} parts={[{ share: left / rest.whole, color: 'var(--brand)' }]} />
                    <span className="flex-1">{t('Rest')}</span>
                    <span role="timer" className="text-lg font-semibold tabular-nums">
                        {clockText(left)}
                    </span>
                    <Button size="sm" variant="outline" onClick={() => setRest(null)}>
                        {t('Skip')}
                    </Button>
                </footer>
            )}
        </Shell>
    );
}
