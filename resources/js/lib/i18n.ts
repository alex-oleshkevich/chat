type Entry = string | Partial<Record<Intl.LDMLPluralRule, string>>;

const files = import.meta.glob<Record<string, Entry>>('../../../lang/*.json', { import: 'default' });

export const LANGUAGES = { en: 'English', ru: 'Русский', uk: 'Українська', pl: 'Polski' } as const;

let entries: Record<string, Entry> = {};
let locale = 'en';
let plural = new Intl.PluralRules(locale);

export async function loadLanguage(next: string) {
    entries = (await files[`../../../lang/${next}.json`]?.()) ?? {};
    locale = next;
    plural = new Intl.PluralRules(next);
}

type Values = Record<string, string | number>;

function fill(text: string, values: Values) {
    return text.replace(/:([a-z_]+)/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

export function t(text: string, values: Values = {}) {
    const entry = entries[text];

    return fill(typeof entry === 'string' && entry !== '' ? entry : text, values);
}

export function tn(count: number, one: string, many: string, values: Values = {}) {
    const entry = entries[many];
    const text =
        (typeof entry === 'object' ? (entry[plural.select(count)] ?? entry.other) : undefined) ??
        (count === 1 ? one : many);

    return fill(text, { count: count.toLocaleString(locale), ...values });
}

const dollarStyle = { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' } as const;
let cents: Intl.NumberFormat | undefined;
let fractions: Intl.NumberFormat | undefined;

export function money(nano: number) {
    const dollars = nano / 1e9;
    if (dollars > 0 && dollars < 0.01) {
        fractions ??= new Intl.NumberFormat(locale, { ...dollarStyle, maximumSignificantDigits: 1 });

        return fractions.format(Math.max(dollars, 0.0001));
    }
    cents ??= new Intl.NumberFormat(locale, { ...dollarStyle, trailingZeroDisplay: 'stripIfInteger' });

    return cents.format(dollars);
}

export function shortDate(ms: number) {
    const date = new Date(ms);
    const now = new Date();
    if (date.toDateString() === now.toDateString()) {
        return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
    }

    return date.toLocaleDateString(locale, {
        day: 'numeric',
        month: 'short',
        year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    });
}

export function monthName(ms: number) {
    return new Date(ms).toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function approx(count: number) {
    return new Intl.NumberFormat(locale, { maximumSignificantDigits: 2 }).format(count);
}
