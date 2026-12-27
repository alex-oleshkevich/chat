import { useEffect, useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';
import type { FormulaParser } from 'fast-formula-parser';
import { cn } from 'cn';

type Cell = string | number | boolean | null;

interface Book {
    sheets: { name: string; rows: Cell[][] }[];
}

interface SheetProps {
    content: string;
    onChange?: (content: string) => void;
}

function letters(column: number): string {
    return column < 26
        ? String.fromCharCode(65 + column)
        : letters(Math.floor(column / 26) - 1) + String.fromCharCode(65 + (column % 26));
}

function useFormulas(needed: boolean) {
    const [Parser, setParser] = useState<{ make: typeof FormulaParser }>();
    useEffect(() => {
        if (needed) {
            void import('fast-formula-parser').then((module) => setParser({ make: module.default }));
        }
    }, [needed]);

    return Parser?.make;
}

const isFormula = (cell: Cell | undefined): cell is string => typeof cell === 'string' && cell.startsWith('=');

/** Counts formulas on demand; a cell that refers to itself shows a mark instead of hanging. */
function calculator(book: Book, Parser: typeof FormulaParser | undefined) {
    const done = new Map<string, Cell>();
    const read = (sheet: string, row: number, column: number): Cell => {
        const cell = book.sheets.find((item) => item.name === sheet)?.rows[row - 1]?.[column - 1] ?? null;
        if (!isFormula(cell) || !Parser) {
            return cell;
        }
        const key = `${sheet}!${row}:${column}`;
        if (!done.has(key)) {
            done.set(key, '↻');
            try {
                const value: unknown = parser?.parse(cell.slice(1), { sheet, row, col: column });
                done.set(key, value instanceof Error ? value.message : (value as Cell));
            } catch {
                done.set(key, '#ERROR!');
            }
        }

        return done.get(key) ?? null;
    };
    const parser =
        Parser &&
        new Parser({
            onCell: ({ sheet, row, col }) => read(sheet, row, col),
            onRange: ({ sheet, from, to }) => {
                const rows = book.sheets.find((item) => item.name === sheet)?.rows.length ?? 0;
                const values: Cell[][] = [];
                for (let row = from.row; row <= Math.min(to.row, rows); row++) {
                    values.push([]);
                    for (let column = from.col; column <= Math.min(to.col, 200); column++) {
                        values[values.length - 1].push(read(sheet, row, column));
                    }
                }

                return values;
            },
        });

    return read;
}

function shown(value: Cell) {
    return typeof value === 'number' ? (Math.round(value * 1e6) / 1e6).toLocaleString() : String(value ?? '');
}

function typed(text: string): Cell {
    const number = Number(text.replace(',', '.'));

    return text.trim() !== '' && !Number.isNaN(number) ? number : text || null;
}

export function Sheet({ content, onChange }: SheetProps) {
    const [book, setBook] = useState(() => JSON.parse(content) as Book);
    const [open, setOpen] = useState(0);
    const [editing, setEditing] = useState<[number, number]>();
    const [changed, setChanged] = useState(false);
    const hasFormulas = useMemo(
        () => book.sheets.some((sheet) => sheet.rows.some((row) => row.some(isFormula))),
        [book],
    );
    const Parser = useFormulas(hasFormulas);
    const read = useMemo(() => calculator(book, Parser), [book, Parser]);

    const sheet = book.sheets[open] ?? book.sheets[0];
    const width = Math.max(1, ...sheet.rows.map((row) => row.length));

    function put(row: number, column: number, text: string) {
        setEditing(undefined);
        if (text === String(sheet.rows[row][column] ?? '')) {
            return;
        }
        const sheets = book.sheets.map((item) =>
            item === sheet
                ? {
                      ...item,
                      rows: item.rows.map((cells, index) =>
                          index === row
                              ? Array.from({ length: Math.max(cells.length, column + 1) }, (_, at) =>
                                    at === column ? typed(text) : (cells[at] ?? null),
                                )
                              : cells,
                      ),
                  }
                : item,
        );
        setBook({ ...book, sheets });
        setChanged(true);
    }

    return (
        <div className="flex size-full min-h-0 flex-col overflow-hidden rounded-xl bg-card shadow-hairline">
            <div className="min-h-0 flex-1 overflow-auto">
                <table className="border-separate border-spacing-0 text-[13.5px] tabular-nums">
                    <thead>
                        <tr>
                            <td className="sticky start-0 top-0 z-20 border-e border-b bg-muted" />
                            {Array.from({ length: width }, (_, column) => (
                                <th
                                    key={column}
                                    scope="col"
                                    className="sticky top-0 z-10 h-7 border-e border-b bg-muted px-3 text-xs font-normal text-muted-foreground"
                                >
                                    {letters(column)}
                                </th>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {sheet.rows.map((cells, row) => (
                            <tr key={row}>
                                <th
                                    scope="row"
                                    className="sticky start-0 z-10 min-w-10 border-e border-b bg-muted px-2 text-xs font-normal text-muted-foreground"
                                >
                                    {row + 1}
                                </th>
                                {Array.from({ length: width }, (_, column) => {
                                    const cell = cells[column] ?? null;
                                    const value = read(sheet.name, row + 1, column + 1);
                                    const active = editing?.[0] === row && editing[1] === column;

                                    return (
                                        <td
                                            key={column}
                                            title={isFormula(cell) ? cell : undefined}
                                            className={cn(
                                                'h-8 max-w-80 min-w-20 truncate border-e border-b px-3',
                                                typeof value === 'number' && 'text-end',
                                                row === 0 && 'font-semibold',
                                                active && 'p-0',
                                            )}
                                            onDoubleClick={() => onChange && setEditing([row, column])}
                                        >
                                            {active ? (
                                                <input
                                                    autoFocus
                                                    aria-label={`${letters(column)}${row + 1}`}
                                                    defaultValue={String(cell ?? '')}
                                                    className="h-8 w-full min-w-28 bg-brand-soft px-3 outline-2 outline-brand"
                                                    onBlur={(event) => put(row, column, event.target.value)}
                                                    onKeyDown={(event) => {
                                                        if (event.key === 'Enter') {
                                                            event.currentTarget.blur();
                                                        }
                                                        if (event.key === 'Escape') {
                                                            setEditing(undefined);
                                                        }
                                                    }}
                                                />
                                            ) : (
                                                shown(value)
                                            )}
                                        </td>
                                    );
                                })}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <footer className="flex h-11 shrink-0 items-center gap-1 border-t px-2">
                {book.sheets.map((item, index) => (
                    <Button
                        key={item.name}
                        size="sm"
                        variant={index === open ? 'secondary' : 'ghost'}
                        onClick={() => setOpen(index)}
                    >
                        {item.name}
                    </Button>
                ))}
                <span className="flex-1" />
                {onChange && !changed && (
                    <span className="px-2 text-[13px] text-muted-foreground">
                        <span className="pointer-coarse:hidden">{t('Double click changes a cell')}</span>
                        <span className="hidden pointer-coarse:inline">{t('Tap a cell twice to change it')}</span>
                    </span>
                )}
                {changed && (
                    <Button
                        size="sm"
                        onClick={() => {
                            onChange?.(JSON.stringify(book));
                            setChanged(false);
                        }}
                    >
                        {t('Save')}
                    </Button>
                )}
            </footer>
        </div>
    );
}
