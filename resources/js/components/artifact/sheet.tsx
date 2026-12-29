import { useMemo, useState } from 'react';

import { Button } from '@/components/ui/button';
import { calculator, hasFormulas, isFormula, useFormulas, type Book, type Cell } from '@/lib/formulas';
import { locale, t } from '@/lib/i18n';
import { cn } from 'cn';

interface SheetProps {
    content: string;
    /** Every change, before it is saved. */
    onChange?: (content: string) => void;
    /** There is something to save. */
    onSave?: () => void;
}

function letters(column: number): string {
    return column < 26
        ? String.fromCharCode(65 + column)
        : letters(Math.floor(column / 26) - 1) + String.fromCharCode(65 + (column % 26));
}

function shown(value: Cell | Error) {
    if (value instanceof Error) {
        return value.name;
    }

    return typeof value === 'number' ? value.toLocaleString(locale(), { maximumFractionDigits: 6 }) : written(value);
}

const usesComma = () => (1.5).toLocaleString(locale()).includes(',');

/** A cell as a person writes it. */
function written(cell: Cell) {
    return typeof cell === 'number' && usesComma() ? String(cell).replace('.', ',') : String(cell ?? '');
}

function typed(text: string): Cell {
    const words = text.trim();
    const [grouped, gap] = usesComma()
        ? [/^-?\d{1,3}(\s\d{3})+([.,]\d+)?$/, /\s/g]
        : [/^-?\d{1,3}(,\d{3})+(\.\d+)?$/, /,/g];
    const number = Number((grouped.test(words) ? words.replaceAll(gap, '') : words).replace(',', '.'));

    return words !== '' && !Number.isNaN(number) ? number : text || null;
}

export function Sheet({ content, onChange, onSave }: SheetProps) {
    const [book, setBook] = useState(() => JSON.parse(content) as Book);
    const [open, setOpen] = useState(0);
    const [editing, setEditing] = useState<[number, number]>();
    const functions = useFormulas(useMemo(() => hasFormulas(book), [book]));
    const read = useMemo(() => calculator(book, functions), [book, functions]);

    const sheet = book.sheets[open] ?? book.sheets[0];
    const width = Math.max(1, ...sheet.rows.map((row) => row.length));

    function put(row: number, column: number, text: string) {
        setEditing(undefined);
        if (!onChange || text === written(sheet.rows[row][column] ?? null)) {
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
        const next = { ...book, sheets };
        setBook(next);
        onChange(JSON.stringify(next));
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
                                                value instanceof Error && 'text-end text-destructive',
                                                row === 0 && 'font-semibold',
                                                active && 'p-0',
                                            )}
                                            onDoubleClick={() => onChange && setEditing([row, column])}
                                        >
                                            {active ? (
                                                <input
                                                    autoFocus
                                                    aria-label={`${letters(column)}${row + 1}`}
                                                    defaultValue={written(cell)}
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
                {onChange && !onSave && (
                    <span className="px-2 text-[13px] text-muted-foreground">
                        <span className="pointer-coarse:hidden">{t('Double click changes a cell')}</span>
                        <span className="hidden pointer-coarse:inline">{t('Tap a cell twice to change it')}</span>
                    </span>
                )}
                {onSave && (
                    <Button size="sm" disabled={!onChange} onClick={onSave}>
                        {t('Save')}
                    </Button>
                )}
            </footer>
        </div>
    );
}
