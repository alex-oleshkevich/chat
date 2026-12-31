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

    const rowsOf = (sheet: string) => book.sheets.find((item) => item.name === sheet)?.rows;
    const at = (sheet: string, row: number, col: number) => rowsOf(sheet)?.[row - 1]?.[col - 1] ?? null;

    function read(sheet: string, row: number, column: number): Cell | Error {
        const cell = at(sheet, row, column);
        if (!isFormula(cell)) {
            return cell;
        }
        // The functions are still on their way.
        if (!functions) {
            return null;
        }
        const key = keyOf({ sheet, row, col: column });
        if (!done.has(key)) {
            settle({ sheet, row, col: column }, functions);
        }

        return done.get(key) ?? null;
    }

    const keyOf = ({ sheet, row, col }: Position) => `${sheet}!${row}:${col}`;

    /**
     * Counts a cell after those it names, on a stack of its own: one formula calling the next would end the stack of the
     * browser after a few hundred cells, and each depth costs a parser.
     */
    function settle(first: Position, functions: Functions) {
        const waiting = [first];
        const opened = new Set<string>();
        for (let next = waiting.at(-1); next; next = waiting.at(-1)) {
            const key = keyOf(next);
            if (opened.delete(key)) {
                waiting.pop();
                evaluate(next, functions);
            } else if (done.has(key)) {
                waiting.pop();
            } else {
                opened.add(key);
                // Until it is counted, so a cell that needs itself shows it.
                done.set(key, new functions.FormulaError('↻'));
                for (const cell of named(next, functions)) {
                    if (!done.has(keyOf(cell))) {
                        waiting.push(cell);
                    }
                }
            }
        }
    }

    function named(position: Position, functions: Functions) {
        const formula = String(at(position.sheet, position.row, position.col)).slice(1);
        const cells: Position[] = [];
        const add = (sheet: string, row: number, col: number) => {
            if (isFormula(at(sheet, row, col))) {
                cells.push({ sheet, row, col });
            }
        };
        for (const reference of functions.referencesOf(formula, position)) {
            if ('from' in reference) {
                const { sheet, from, to } = reference;
                for (let row = from.row; row <= Math.min(to.row, rowsOf(sheet)?.length ?? 0); row++) {
                    for (let col = from.col; col <= Math.min(to.col, 200); col++) {
                        add(sheet, row, col);
                    }
                }
            } else {
                add(reference.sheet, reference.row, reference.col);
            }
        }

        // The last is counted first, and a column that adds up its own upper part is read from the top.
        return cells.reverse();
    }

    function evaluate(position: Position, functions: Functions) {
        const { sheet, row, col } = position;
        const key = keyOf(position);
        const parser = (parsers[depth] ??= functions.parserFor({ onCell, onRange }));
        depth++;
        try {
            const formula = String(at(sheet, row, col)).slice(1);
            done.set(key, parser.parse(formula, { sheet, row, col }) as Cell | Error);
        } catch (error) {
            done.set(key, error instanceof Error ? error : new functions.FormulaError('#ERROR!'));
        }
        depth--;
    }

    const onCell = ({ sheet, row, col }: Position) => read(sheet, row, col);

    function onRange({ sheet, from, to }: { sheet: string; from: Position; to: Position }) {
        const rows = rowsOf(sheet)?.length ?? 0;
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
