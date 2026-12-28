import { locale, t } from '@/lib/i18n';

// The JavaScript engine of the phone does not write units and short numbers on every system.
const WORDS: Record<string, { hour: string; minute: string; powers: [string, string, string] }> = {
    en: { hour: 'hr', minute: 'min', powers: ['K', 'M', 'B'] },
    ru: { hour: 'ч', minute: 'мин', powers: [' тыс.', ' млн', ' млрд'] },
    uk: { hour: 'год', minute: 'хв', powers: [' тис.', ' млн', ' млрд'] },
    pl: { hour: 'godz.', minute: 'min', powers: [' tys.', ' mln', ' mld'] },
};

const words = () => WORDS[locale()] ?? WORDS.en;

export function num(value: number, digits = Math.abs(value) < 1 ? 2 : Math.abs(value) < 10 ? 1 : 0) {
    return value.toLocaleString(locale(), { maximumFractionDigits: digits });
}

export function precise(value: number, digits: number) {
    return value.toLocaleString(locale(), { maximumSignificantDigits: digits });
}

export function shortNum(value: number) {
    const power = Math.min(3, Math.floor(Math.log10(Math.max(1, Math.abs(value))) / 3));

    return power === 0 ? num(value, 1) : num(value / 1000 ** power, 1) + words().powers[power - 1];
}

export function cash(value: number, currency: string, digits?: number) {
    const [least, most] = [digits ?? (Number.isInteger(value) ? 0 : 2), digits ?? 2];
    const amount = { minimumFractionDigits: least, maximumFractionDigits: most };
    try {
        return value.toLocaleString(locale(), {
            style: 'currency',
            currency,
            currencyDisplay: 'narrowSymbol',
            ...amount,
        });
    } catch {
        return `${value.toLocaleString(locale(), amount)} ${currency}`;
    }
}

export function clockText(seconds: number) {
    const whole = Math.max(0, Math.ceil(seconds));
    const parts = [Math.floor(whole / 60) % 60, whole % 60].map((part) => String(part).padStart(2, '0'));

    return whole >= 3600 ? `${Math.floor(whole / 3600)}:${parts.join(':')}` : parts.join(':');
}

export function duration(minutes: number) {
    const whole = Math.round(minutes);
    const [hours, rest] = [Math.floor(whole / 60), whole % 60];
    const { hour, minute } = words();

    return [hours > 0 && `${hours} ${hour}`, (rest > 0 || hours === 0) && `${rest} ${minute}`]
        .filter(Boolean)
        .join(' ');
}

export function currencyName(code: string) {
    try {
        return new Intl.DisplayNames(locale(), { type: 'currency' }).of(code) ?? code;
    } catch {
        return code;
    }
}

export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The date and the hour of a moment on the clocks of a time zone. */
export function clockIn(at: number, timeZone: string) {
    const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone,
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    }).formatToParts(at);
    const part = (name: string) => parts.find(({ type }) => type === name)?.value ?? '';

    return {
        day: [part('year'), part('month'), part('day')].join('-'),
        hour: (Number(part('hour')) % 24) + Number(part('minute')) / 60,
    };
}

/** A day by how far it is from today. Farther ones are called by the day of the week. */
export function dayWords(days: number) {
    const near: Record<number, string> = { [-1]: t('Yesterday'), 0: t('Today'), 1: t('Tomorrow') };

    return near[days] ?? new Date(Date.now() + days * 86_400_000).toLocaleDateString(locale(), { weekday: 'long' });
}
