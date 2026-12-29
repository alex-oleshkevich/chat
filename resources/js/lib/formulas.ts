import { useEffect, useState } from 'react';
import type { FormulaParser, Position } from 'fast-formula-parser';

type Functions = typeof import('@/lib/functions');

export type Cell = string | number | boolean | null;

export interface Book {
    sheets: { name: string; rows: Cell[][] }[];
}

export const isFormula = (cell: Cell | undefined): cell is string => typeof cell === 'string' && cell.startsWith('=');

export const hasFormulas = (book: Book) =>
    book.sheets.some((sheet) => sheet.rows.some((row) => row.some((cell) => isFormula(cell))));

const load = () => import('@/lib/functions');

export function useFormulas(needed: boolean) {
    const [found, setFound] = useState<Functions>();
    useEffect(() => {
        if (needed) {
            void load().then((module) => setFound(module));
        }
    }, [needed]);

    return found;
}

/** Counts formulas on demand. A mistake in one cell shows in every cell that counts with it, also where a cell needs itself. */
export function calculator(book: Book, functions: Functions | undefined) {
    const done = new Map<string, Cell | Error>();
    // A parser cannot begin a formula in the middle of another one, so each depth has its own.
    const parsers: FormulaParser[] = [];
    let depth = 0;

    function read(sheet: string, row: number, column: number): Cell | Error {
        const cell = book.sheets.find((item) => item.name === sheet)?.rows[row - 1]?.[column - 1] ?? null;
        if (!isFormula(cell)) {
            return cell;
        }
        // The functions are still on their way.
        if (!functions) {
            return null;
        }
        const key = `${sheet}!${row}:${column}`;
        if (!done.has(key)) {
            done.set(key, new functions.FormulaError('↻'));
            const parser = (parsers[depth] ??= functions.parserFor({ onCell, onRange }));
            depth++;
            try {
                done.set(key, parser.parse(cell.slice(1), { sheet, row, col: column }) as Cell | Error);
            } catch (error) {
                done.set(key, error instanceof Error ? error : new functions.FormulaError('#ERROR!'));
            }
            depth--;
        }

        return done.get(key) ?? null;
    }

    const onCell = ({ sheet, row, col }: Position) => read(sheet, row, col);

    function onRange({ sheet, from, to }: { sheet: string; from: Position; to: Position }) {
        const rows = book.sheets.find((item) => item.name === sheet)?.rows.length ?? 0;
        const values: (Cell | Error)[][] = [];
        for (let row = from.row; row <= Math.min(to.row, rows); row++) {
            values.push([]);
            for (let column = from.col; column <= Math.min(to.col, 200); column++) {
                values[values.length - 1].push(read(sheet, row, column));
            }
        }

        return values;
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
