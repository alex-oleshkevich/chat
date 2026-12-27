import { locale, t } from '@/lib/i18n';
import type { Loop } from '@/types';

export interface Cadence {
    every: 'hour' | 'day' | 'week' | 'month';
    time: string;
    weekdays: number[];
    month_day: number;
}

export const EVERY_MORNING: Cadence = { every: 'day', time: '09:00', weekdays: [1], month_day: 1 };

/** 1 is Monday. The first of January 2024 was one. */
export function weekday(day: number, width: 'long' | 'short' = 'long') {
    return new Date(Date.UTC(2024, 0, day)).toLocaleDateString(locale(), { weekday: width, timeZone: 'UTC' });
}

export function describe({ every, time, weekdays, month_day }: Cadence) {
    switch (every) {
        case 'hour':
            return t('every hour at :minute min', { minute: time.split(':')[1] ?? '00' });
        case 'day':
            return t('every day, :time', { time });
        case 'week':
            return `${[...weekdays]
                .sort((one, other) => one - other)
                .map((day) => weekday(day))
                .join(', ')}, ${time}`;
        case 'month':
            return t('on day :day of the month, :time', { day: month_day, time });
    }
}

export const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Today, yesterday and tomorrow by their names, other days by the date. */
function dayName(ms: number) {
    const days = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000);

    return Math.abs(days) <= 1
        ? new Intl.RelativeTimeFormat(locale(), { numeric: 'auto' }).format(days, 'day')
        : new Date(ms).toLocaleDateString(locale(), { day: 'numeric', month: 'long' });
}

export function dayTime(ms: number) {
    return `${dayName(ms)}, ${new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}`;
}

/** The hour is already in the schedule, unless it runs every hour or lives in another time zone. */
export function nextTime({ cadence, timezone }: Pick<Loop, 'cadence' | 'timezone'>, at: number) {
    return cadence.every === 'hour' || timezone !== TIMEZONE ? dayTime(at) : dayName(at);
}
