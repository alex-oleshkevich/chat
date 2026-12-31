type Entry = string | Partial<Record<Intl.LDMLPluralRule, string>>;

const files = import.meta.glob<Record<string, Entry>>('../../../lang/*.json', { import: 'default' });

export const LANGUAGES = { en: 'English', ru: 'Русский', uk: 'Українська', pl: 'Polski' } as const;

let entries: Record<string, Entry> = {};
let current = 'en';
let plural = new Intl.PluralRules(current);

export async function loadLanguage(next: string) {
    entries = (await files[`../../../lang/${next}.json`]?.()) ?? {};
    current = next;
    plural = new Intl.PluralRules(next);
}

export const locale = () => current;

/** The words are loaded once with the page, and another person may speak another language. */
export function followLanguage(next: string) {
    if (next !== current) {
        location.reload();
    }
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
        (typeof entry === 'object' ? (entry[plural.select(count)] ?? entry.other) : entry || undefined) ??
        (count === 1 ? one : many);

    return fill(text, { count: count.toLocaleString(current), ...values });
}

const dollarStyle = { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' } as const;
let cents: Intl.NumberFormat | undefined;
let fractions: Intl.NumberFormat | undefined;
let prices: Intl.NumberFormat | undefined;

export function money(nano: number) {
    const dollars = nano / 1e9;
    if (dollars > 0 && dollars < 0.01) {
        fractions ??= new Intl.NumberFormat(current, { ...dollarStyle, maximumSignificantDigits: 1 });

        return fractions.format(Math.max(dollars, 0.0001));
    }
    cents ??= new Intl.NumberFormat(current, { ...dollarStyle, trailingZeroDisplay: 'stripIfInteger' });

    return cents.format(dollars);
}

/** Prices are compared here, so small ones keep two digits. */
export function exact(nano: number) {
    prices ??= new Intl.NumberFormat(current, {
        ...dollarStyle,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        maximumSignificantDigits: 2,
        roundingPriority: 'morePrecision',
    });

    return prices.format(nano / 1e9);
}

export const count = (value: number) => value.toLocaleString(locale());

/** The day, and the time if there is one, that a person chose in a date field: `2026-01-05` or `2026-01-05T10:30`. */
export function chosenDate(value: string) {
    const timed = value.includes('T');

    // A day without a time would be read as midnight in London, which is the day before west of it.
    return new Date(timed ? value : `${value}T00:00`).toLocaleString(locale(), {
        dateStyle: 'long',
        timeStyle: timed ? 'short' : undefined,
    });
}

/** The price of a plan in the currency it is sold for, without empty cents. */
export function price(cents: number, currency: string) {
    return (cents / 100).toLocaleString(locale(), {
        style: 'currency',
        currency,
        currencyDisplay: 'narrowSymbol',
        minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    });
}

/** The sign of a currency as it stands beside a price. */
export function sign(currency: string) {
    return (
        new Intl.NumberFormat(current, { style: 'currency', currency, currencyDisplay: 'narrowSymbol' })
            .formatToParts(0)
            .find((part) => part.type === 'currency')?.value ?? currency
    );
}

export function shortDate(ms: number) {
    const date = new Date(ms);
    const now = new Date();
    if (date.toDateString() === now.toDateString()) {
        return date.toLocaleTimeString(current, { hour: '2-digit', minute: '2-digit' });
    }

    return date.toLocaleDateString(current, {
        day: 'numeric',
        month: 'short',
        year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
    });
}

export function monthName(ms: number) {
    return new Date(ms).toLocaleDateString(current, { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function approx(count: number) {
    return new Intl.NumberFormat(current, { maximumSignificantDigits: 2 }).format(count);
}
