import { locale, t } from '@/lib/i18n';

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

export function runsInMonth({ every, weekdays }: Cadence) {
    return { hour: 730, day: 30.4, week: 4.35 * weekdays.length, month: 1 }[every];
}

export const TIMEZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function dateTime(ms: number, timezone?: string) {
    return new Date(ms).toLocaleString(locale(), {
        day: 'numeric',
        month: 'long',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: timezone,
    });
}
