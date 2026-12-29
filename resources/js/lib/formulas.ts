import { useEffect, useState } from 'react';
import type { FormulaArgument, FormulaParser } from 'fast-formula-parser';

type Parser = typeof FormulaParser;

export type Cell = string | number | boolean | null;

export interface Book {
    sheets: { name: string; rows: Cell[][] }[];
}

export const isFormula = (cell: Cell | undefined): cell is string => typeof cell === 'string' && cell.startsWith('=');

export const hasFormulas = (book: Book) =>
    book.sheets.some((sheet) => sheet.rows.some((row) => row.some((cell) => isFormula(cell))));

const load = () => import('fast-formula-parser').then((module) => module.default);

export function useFormulas(needed: boolean) {
    const [found, setFound] = useState<{ Parser: Parser }>();
    useEffect(() => {
        if (needed) {
            void load().then((Parser) => setFound({ Parser }));
        }
    }, [needed]);

    return found?.Parser;
}

const valuesOf = (args: FormulaArgument[]) =>
    args.flatMap(({ value }) => (Array.isArray(value) ? value.flat() : [value]) as unknown[]);

const numbersOf = (args: FormulaArgument[]) =>
    valuesOf(args).filter((value): value is number => typeof value === 'number');

/** The library does not know these. */
const MISSING = {
    MIN: (...args: FormulaArgument[]) => numbersOf(args).sort((one, other) => one - other)[0] ?? 0,
    MAX: (...args: FormulaArgument[]) => numbersOf(args).sort((one, other) => other - one)[0] ?? 0,
    COUNTA: (...args: FormulaArgument[]) => valuesOf(args).filter((value) => value !== null && value !== '').length,
};

const OVER_CELLS = ['SUM', 'AVERAGE', 'PRODUCT', 'SUMPRODUCT', 'MIN', 'MAX'];

/** Counts formulas on demand. A mistake in one cell shows in every cell that counts with it, also where a cell needs itself. */
export function calculator(book: Book, Parser: Parser | undefined) {
    const done = new Map<string, Cell | Error>();
    // A parser cannot begin a formula in the middle of another one, so each depth has its own.
    const parsers: FormulaParser[] = [];
    let depth = 0;

    function read(sheet: string, row: number, column: number): Cell | Error {
        const cell = book.sheets.find((item) => item.name === sheet)?.rows[row - 1]?.[column - 1] ?? null;
        if (!isFormula(cell) || !Parser) {
            return cell;
        }
        const key = `${sheet}!${row}:${column}`;
        if (!done.has(key)) {
            done.set(key, new Parser.FormulaError('↻'));
            const parser = (parsers[depth] ??= parserFor(Parser));
            depth++;
            try {
                done.set(key, parser.parse(cell.slice(1), { sheet, row, col: column }) as Cell | Error);
            } catch (error) {
                done.set(key, error instanceof Error ? error : new Parser.FormulaError('#ERROR!'));
            }
            depth--;
        }

        return done.get(key) ?? null;
    }

    function parserFor(Known: Parser) {
        const parser = new Known({
            functions: MISSING,
            onCell: ({ sheet, row, col }) => read(sheet, row, col),
            onRange: ({ sheet, from, to }) => {
                const rows = book.sheets.find((item) => item.name === sheet)?.rows.length ?? 0;
                const values: (Cell | Error)[][] = [];
                for (let row = from.row; row <= Math.min(to.row, rows); row++) {
                    values.push([]);
                    for (let column = from.col; column <= Math.min(to.col, 200); column++) {
                        values[values.length - 1].push(read(sheet, row, column));
                    }
                }

                return values;
            },
        });
        // By itself the library leaves a mistake out of the sum, and a wrong total looks right.
        for (const name of OVER_CELLS) {
            const count = parser.functions[name];
            parser.functions[name] = (...args) =>
                valuesOf(args).find((value) => value instanceof Error) ?? count(...args);
        }

        return parser;
    }

    return read;
}

/** What every formula gives, in the places of their cells. */
export async function count(book: Book) {
    const read = calculator(book, await load());

    return book.sheets.map((sheet) =>
        sheet.rows.map((cells, row) =>
            cells.map((cell, column) => {
                const value = isFormula(cell) ? read(sheet.name, row + 1, column + 1) : null;

                return value instanceof Error ? value.name : value;
            }),
        ),
    );
}
