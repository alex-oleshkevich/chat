import { t } from '@/lib/i18n';

export type Quantity = 'length' | 'weight' | 'volume' | 'temperature' | 'speed' | 'area' | 'data';

/** How many base units are in one. The server knows the same names in cards.rs. */
export const UNITS: Record<Quantity, Record<string, number>> = {
    length: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344 },
    weight: { g: 0.001, kg: 1, t: 1000, oz: 0.028349523125, lb: 0.45359237 },
    volume: {
        ml: 0.001,
        l: 1,
        tsp: 0.00492892159375,
        tbsp: 0.01478676478125,
        cup: 0.2365882365,
        pt: 0.473176473,
        gal: 3.785411784,
    },
    temperature: { c: 1, f: 1, k: 1 },
    speed: { ms: 1, kmh: 1 / 3.6, mph: 0.44704, kn: 1852 / 3600 },
    area: { m2: 1, km2: 1e6, ha: 1e4, ft2: 0.09290304, ac: 4046.8564224 },
    data: { kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12 },
};

const toCelsius: Record<string, (value: number) => number> = {
    c: (value) => value,
    f: (value) => ((value - 32) * 5) / 9,
    k: (value) => value - 273.15,
};
const fromCelsius: Record<string, (value: number) => number> = {
    c: (value) => value,
    f: (value) => (value * 9) / 5 + 32,
    k: (value) => value + 273.15,
};

export function convert(quantity: Quantity, value: number, from: string, to: string) {
    if (quantity === 'temperature') {
        return fromCelsius[to](toCelsius[from](value));
    }

    return (value * UNITS[quantity][from]) / UNITS[quantity][to];
}

export const unitNames = (): Record<string, string> => ({
    mm: t('millimeters'),
    cm: t('centimeters'),
    m: t('meters'),
    km: t('kilometers'),
    in: t('inches'),
    ft: t('feet'),
    yd: t('yards'),
    mi: t('miles'),
    g: t('grams'),
    kg: t('kilograms'),
    t: t('tonnes'),
    oz: t('ounces'),
    lb: t('pounds'),
    ml: t('milliliters'),
    l: t('liters'),
    tsp: t('teaspoons'),
    tbsp: t('tablespoons'),
    cup: t('US cups'),
    pt: t('US pints'),
    gal: t('US gallons'),
    c: '°C',
    f: '°F',
    k: 'K',
    ms: t('m/s'),
    kmh: t('km/h'),
    mph: t('mph'),
    kn: t('knots'),
    m2: t('square meters'),
    km2: t('square kilometers'),
    ha: t('hectares'),
    ft2: t('square feet'),
    ac: t('acres'),
    kb: 'KB',
    mb: 'MB',
    gb: 'GB',
    tb: 'TB',
});
