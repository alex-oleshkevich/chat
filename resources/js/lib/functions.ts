import * as more from '@formulajs/formulajs';
import Parser, { type FormulaArgument, type FormulaFunction, type Position } from 'fast-formula-parser';

type Value = string | number | boolean | null | undefined;

const { FormulaError } = Parser;

const listOf = ({ value }: FormulaArgument) => (Array.isArray(value) ? value.flat() : [value]) as (Value | Error)[];

export const valuesOf = (args: FormulaArgument[]) => args.flatMap(listOf);

const numbersOf = (args: FormulaArgument[]) =>
    valuesOf(args).filter((value): value is number => typeof value === 'number');

const scalar = ({ value, omitted }: FormulaArgument) => (omitted ? undefined : (value as Value));

const sum = (numbers: number[]) => numbers.reduce((total, number) => total + number, 0);

const average = (numbers: number[]) => (numbers.length ? sum(numbers) / numbers.length : new FormulaError('#DIV/0!'));

const least = (numbers: number[]) => numbers.reduce((one, other) => Math.min(one, other), Infinity);

const most = (numbers: number[]) => numbers.reduce((one, other) => Math.max(one, other), -Infinity);

const orZero = (number: number) => (Number.isFinite(number) ? number : 0);

const folded = (value: unknown) => (typeof value === 'string' ? value.toLowerCase() : value);

function numberIn(text: string) {
    const plain = text.replace(/\s/g, '');
    const number = /^[+-]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(plain) ? plain.replaceAll(',', '') : plain.replace(',', '.');
    const [, digits, percent] = /^(.*?)(%?)$/.exec(number) ?? [];

    return digits ? Number(digits) / (percent ? 100 : 1) : NaN;
}

/** Reads a condition like ">=5", "<>да" or "ко*" and tells which cells fit it. */
function condition(wanted: Value) {
    const [, sign, rest] = /^(<>|>=|<=|=|>|<)?([\s\S]*)$/.exec(String(wanted ?? 0)) ?? [];
    const number = rest.trim() ? Number(rest) : NaN;
    const text = rest.toLowerCase();

    if (sign && sign !== '=' && sign !== '<>') {
        return (cell: unknown) => {
            const by =
                typeof cell === 'number'
                    ? cell - number
                    : typeof cell === 'string' && cell && Number.isNaN(number)
                      ? cell.toLowerCase().localeCompare(text)
                      : NaN;

            return sign === '>' ? by > 0 : sign === '<' ? by < 0 : sign === '>=' ? by >= 0 : by <= 0;
        };
    }

    const pattern = new RegExp(
        `^${text.replace(/~[*?~]|[\\^$.*+?()[\]{}|]/g, (found) =>
            found === '*' ? '[\\s\\S]*' : found === '?' ? '[\\s\\S]' : `\\${found.at(-1)}`,
        )}$`,
    );
    const fits = (cell: unknown) => {
        if (cell instanceof Error) {
            return false;
        }
        if (!text) {
            return cell === null || cell === '';
        }
        if (cell === null || cell === '') {
            return false;
        }

        return Number.isNaN(number)
            ? (typeof cell === 'string' || typeof cell === 'boolean') && pattern.test(String(cell).toLowerCase())
            : typeof cell !== 'boolean' && Number(cell) === number;
    };

    return sign === '<>' ? (cell: unknown) => !fits(cell) : fits;
}

/** The cells of `from` in the places where every range of `pairs` fits its condition. */
function chosen(from: FormulaArgument, pairs: FormulaArgument[]) {
    const values = listOf(from);
    const checks: { cells: unknown[]; fits: (cell: unknown) => boolean }[] = [];
    for (let at = 0; at < pairs.length; at += 2) {
        const cells = listOf(pairs[at]);
        if (!pairs[at + 1] || cells.length !== values.length) {
            throw new FormulaError('#VALUE!');
        }
        checks.push({ cells, fits: condition(scalar(pairs[at + 1])) });
    }

    return values.filter((_, place) => checks.every(({ cells, fits }) => fits(cells[place])));
}

const overChosen =
    (count: (numbers: number[]) => unknown): FormulaFunction =>
    (from, ...pairs) => {
        const values = chosen(from, pairs);

        return values.find((value) => value instanceof Error) ?? count(numbersOf([{ value: values }]));
    };

const total = overChosen(sum);
const mean = overChosen(average);

/** Counts from zero. */
function placeOf(wanted: Value, cells: (Value | Error)[], near: number) {
    const value = folded(wanted ?? 0) as string | number | boolean;
    const place = near
        ? cells.findLastIndex((cell) => {
              const other = folded(cell) as typeof value;

              return typeof other === typeof value && (near > 0 ? other <= value : other >= value);
          })
        : cells.findIndex((cell) => folded(cell) === value);
    if (place < 0) {
        throw new FormulaError('#N/A');
    }

    return place;
}

const nearness = (argument: FormulaArgument | undefined) => Number(argument ? (scalar(argument) ?? 0) : 1);

/** A mistake in any argument is the answer, and the mistakes of the other library become the ones of this. */
const strict =
    (count: FormulaFunction): FormulaFunction =>
    (...args) => {
        const mistake = valuesOf(args).find((value) => value instanceof Error);
        if (mistake) {
            return mistake;
        }
        const result = count(...args);
        if (result instanceof Error) {
            return result.message ? new FormulaError(result.message) : result;
        }

        return result === undefined || (typeof result === 'number' && !Number.isFinite(result))
            ? new FormulaError('#NUM!')
            : result;
    };

type Known = (...args: never[]) => unknown;

const call = (count: Known, ...args: unknown[]) => (count as (...args: unknown[]) => unknown)(...args);

const plain = (count: Known) => strict((...args) => call(count, ...args.map(scalar)));

const overNumbers = (count: Known, least = 1) =>
    strict((...args) => {
        const numbers = numbersOf(args);

        return numbers.length < least ? new FormulaError(least > 1 ? '#DIV/0!' : '#NUM!') : call(count, numbers);
    });

/** The first argument is a range, the others are settings. */
const inNumbers = (count: Known) =>
    strict((range, ...rest) => {
        const numbers = numbersOf([range]);

        return numbers.length ? call(count, numbers, ...rest.map(scalar)) : new FormulaError('#NUM!');
    });

/** Two ranges are read side by side, without the places where one has no number. */
const inPairs = (count: Known) =>
    strict((one, other) => {
        const others = listOf(other);
        const pairs = listOf(one)
            .map((value, place) => [value, others[place]])
            .filter((pair) => pair.every((value) => typeof value === 'number'));

        return pairs.length > 1
            ? call(
                  count,
                  pairs.map(([value]) => value),
                  pairs.map(([, value]) => value),
              )
            : new FormulaError('#DIV/0!');
    });

const rank = strict((value, range, order) => {
    const numbers = numbersOf([range]);
    const wanted = Number(scalar(value));
    if (!numbers.includes(wanted)) {
        return new FormulaError('#N/A');
    }

    return 1 + numbers.filter((number) => (order && scalar(order) ? number < wanted : number > wanted)).length;
});

const mode = strict((...args) => {
    const numbers = numbersOf(args);

    return new Set(numbers).size === numbers.length ? new FormulaError('#N/A') : more.MODESNGL(numbers);
});

const PLAIN = {
    PMT: more.PMT,
    IPMT: more.IPMT,
    PPMT: more.PPMT,
    CUMIPMT: more.CUMIPMT,
    CUMPRINC: more.CUMPRINC,
    FV: more.FV,
    PV: more.PV,
    NPER: more.NPER,
    RATE: more.RATE,
    SLN: more.SLN,
    SYD: more.SYD,
    DB: more.DB,
    DDB: more.DDB,
    EFFECT: more.EFFECT,
    NOMINAL: more.NOMINAL,
    LEN: more.LEN,
    UPPER: more.UPPER,
    SUBSTITUTE: more.SUBSTITUTE,
    ISODD: more.ISODD,
    CONVERT: more.CONVERT,
};

const deviation = overNumbers(more.STDEVS, 2);
const deviationOfAll = overNumbers(more.STDEVP);
const variance = overNumbers(more.VARS, 2);
const varianceOfAll = overNumbers(more.VARP);
const percentile = inNumbers(more.PERCENTILEINC);
const quartile = inNumbers(more.QUARTILEINC);

/** The parser does not know these, or knows them only for one case of letters. */
export const functions: Record<string, FormulaFunction> = {
    ...Object.fromEntries(Object.entries(PLAIN).map(([name, count]) => [name, plain(count as Known)])),

    MIN: (...args) => orZero(least(numbersOf(args))),
    MAX: (...args) => orZero(most(numbersOf(args))),
    MEDIAN: overNumbers(more.MEDIAN),
    MODE: mode,
    'MODE.SNGL': mode,
    LARGE: inNumbers(more.LARGE),
    SMALL: inNumbers(more.SMALL),
    RANK: rank,
    'RANK.EQ': rank,
    PERCENTILE: percentile,
    'PERCENTILE.INC': percentile,
    'PERCENTILE.EXC': inNumbers(more.PERCENTILEEXC),
    QUARTILE: quartile,
    'QUARTILE.INC': quartile,
    'QUARTILE.EXC': inNumbers(more.QUARTILEEXC),
    TRIMMEAN: inNumbers(more.TRIMMEAN),
    STDEV: deviation,
    'STDEV.S': deviation,
    STDEVP: deviationOfAll,
    'STDEV.P': deviationOfAll,
    VAR: variance,
    'VAR.S': variance,
    VARP: varianceOfAll,
    'VAR.P': varianceOfAll,
    SLOPE: inPairs(more.SLOPE),
    RSQ: inPairs(more.RSQ),
    PEARSON: inPairs(more.PEARSON),

    COUNTA: (...args) => valuesOf(args).filter((value) => value !== null && value !== '').length,
    COUNTBLANK: (range) => listOf(range).filter((value) => value === null || value === '').length,
    COUNTIF: (range, wanted) => chosen(range, [range, wanted]).length,
    COUNTIFS: (...pairs) => chosen(pairs[0], pairs).length,
    SUMIF: (range, wanted, from = range) => total(from, range, wanted),
    SUMIFS: total,
    AVERAGEIF: (range, wanted, from = range) => mean(from, range, wanted),
    AVERAGEIFS: mean,
    MINIFS: overChosen((numbers) => orZero(least(numbers))),
    MAXIFS: overChosen((numbers) => orZero(most(numbers))),

    MATCH: (wanted, range, near) => placeOf(scalar(wanted), listOf(range), nearness(near)) + 1,
    VLOOKUP: (wanted, { value: table }, column, near) => {
        const rows = table as Value[][];
        const keys = rows.map(([key]) => key);

        return (
            rows[placeOf(scalar(wanted), keys, nearness(near))][Number(scalar(column)) - 1] ?? new FormulaError('#REF!')
        );
    },
    LOOKUP: (wanted, range, from = range) => listOf(from)[placeOf(scalar(wanted), listOf(range), 1)],
    XLOOKUP: (wanted, range, from, otherwise, near) => {
        const [cells, found] = [listOf(range), listOf(from)];
        if (cells.length !== found.length || (near && scalar(near))) {
            return new FormulaError('#VALUE!');
        }
        const place = cells.findIndex((cell) => folded(cell) === folded(scalar(wanted)));

        return place < 0
            ? otherwise && !otherwise.omitted
                ? scalar(otherwise)
                : new FormulaError('#N/A')
            : found[place];
    },
    CHOOSE: (place, ...options) => {
        const option = options[Math.trunc(Number(scalar(place))) - 1];

        return option ? option.value : new FormulaError('#VALUE!');
    },
    SWITCH: (wanted, ...options) => {
        const value = folded(scalar(wanted));
        for (let at = 0; at + 1 < options.length; at += 2) {
            if (folded(options[at].value) === value) {
                return options[at + 1].value;
            }
        }

        return options.length % 2 ? options[options.length - 1].value : new FormulaError('#N/A');
    },

    NPV: strict((rate, ...flows) => call(more.NPV, scalar(rate), ...numbersOf(flows))),
    IRR: inNumbers(more.IRR),
    MIRR: inNumbers(more.MIRR),
    XIRR: strict((flows, dates, guess) =>
        call(more.XIRR, listOf(flows), listOf(dates), ...(guess ? [scalar(guess)] : [])),
    ),
    XNPV: strict((rate, flows, dates) => call(more.XNPV, scalar(rate), listOf(flows), listOf(dates))),

    TEXTJOIN: strict((mark, skip, ...parts) =>
        valuesOf(parts)
            .filter((value) => !scalar(skip) || (value !== null && value !== ''))
            .map((value) => (typeof value === 'boolean' ? String(value).toUpperCase() : (value ?? '')))
            .join(String(scalar(mark) ?? '')),
    ),
    VALUE: strict((text) => {
        const value = scalar(text);
        const number = typeof value === 'number' ? value : numberIn(String(value ?? '0'));

        return Number.isNaN(number) ? new FormulaError('#VALUE!') : number;
    }),
};

/** Without this the parser gives these functions places instead of values. */
const OWN_VALUES = ['SUMIF', 'AVERAGEIF', 'CHOOSE'];

const OVER_CELLS = ['SUM', 'AVERAGE', 'PRODUCT', 'SUMPRODUCT', 'MIN', 'MAX'];

export function parserFor(reading: Pick<ConstructorParameters<typeof Parser>[0], 'onCell' | 'onRange'>) {
    const parser = new Parser({ ...reading, functions });
    parser.funsNeedContext = parser.funsNeedContext.filter((name) => !OWN_VALUES.includes(name));
    parser.funsNeedContextAndNoDataRetrieve = parser.funsNeedContextAndNoDataRetrieve.filter(
        (name) => !OWN_VALUES.includes(name),
    );
    // By itself the library leaves a mistake out of the sum, and a wrong total looks right.
    for (const name of OVER_CELLS) {
        const count = parser.functions[name];
        parser.functions[name] = (...args) => valuesOf(args).find((value) => value instanceof Error) ?? count(...args);
    }

    return parser;
}

const references = new Parser.DepParser();

/** The cells and ranges a formula counts with. What it does not name, such as a whole column, is not listed. */
export const referencesOf = (formula: string, position: Position) => references.parse(formula, position, true);

export { FormulaError };
