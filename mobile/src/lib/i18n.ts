import pl from '../../../lang/pl.json';
import ru from '../../../lang/ru.json';
import uk from '../../../lang/uk.json';

type Entry = string | { [form: string]: string };
type Values = Record<string, string | number>;

const FILES: Record<string, Record<string, Entry>> = { pl, ru, uk };

let current = 'en';
let entries: Record<string, Entry> = {};

export function speak(locale: string) {
    current = locale;
    entries = FILES[locale] ?? {};
}

export const locale = () => current;

function fill(text: string, values: Values) {
    return text.replace(/:([a-z_]+)/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}

export function t(text: string, values: Values = {}) {
    const entry = entries[text];

    return fill(typeof entry === 'string' && entry !== '' ? entry : text, values);
}

// The JavaScript engine of the phone has no Intl.PluralRules on every system.
export function form(language: string, count: number) {
    const [ten, hundred] = [count % 10, count % 100];
    if (language === 'en') {
        return count === 1 ? 'one' : 'other';
    }
    if (language === 'pl' ? count === 1 : ten === 1 && hundred !== 11) {
        return 'one';
    }

    return ten >= 2 && ten <= 4 && (hundred < 12 || hundred > 14) ? 'few' : 'many';
}

export function tn(count: number, one: string, many: string, values: Values = {}) {
    const entry = entries[many];
    const text =
        (typeof entry === 'object' ? (entry[form(current, count)] ?? entry.other) : undefined) ??
        (count === 1 ? one : many);

    return fill(text, { count, ...values });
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
