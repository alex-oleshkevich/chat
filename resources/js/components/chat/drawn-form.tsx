import { useState, type FormEvent, type ReactNode } from 'react';

import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { locale, t } from '@/lib/i18n';
import type { Form, FormAnswer, FormPart, Outgoing } from '@/types';
import { cn } from 'cn';

type Value = string | number | boolean | string[] | undefined;
type Values = Record<string, Value>;

interface Option {
    label: string;
    value: string;
    hint?: string;
    amount?: number;
}

const SHORT = 12;

const text = (part: FormPart, name: string) => (typeof part[name] === 'string' ? part[name] : '');
const number = (part: FormPart, name: string) => (typeof part[name] === 'number' ? part[name] : undefined);
const optionsOf = (part: FormPart) => (part.options ?? []) as Option[];
const pathOf = (part: FormPart) => (part.value as { path?: string } | undefined)?.path;
const isMany = (part: FormPart) => part.variant === 'multipleSelection';

function start(form: Form): Values {
    const values: Values = {};
    for (const part of form.components) {
        const path = pathOf(part);
        if (path) {
            const given = path
                .slice(1)
                .split('/')
                .reduce<unknown>((data, key) => (data as Record<string, unknown> | undefined)?.[key], form.data);
            values[path] = (given as Value) ?? undefined;
        }
    }

    return values;
}

function chosen(part: FormPart, value: Value) {
    const picked = Array.isArray(value) ? value : [value];

    return optionsOf(part).filter((option) => picked.includes(option.value));
}

function shown(part: FormPart, value: Value): string {
    if (part.component === 'CheckBox') {
        return value ? t('yes') : t('no');
    }
    if (part.component === 'ChoicePicker') {
        return chosen(part, value)
            .map((option) => option.label)
            .join(', ');
    }
    if (part.component === 'DateTimeInput' && typeof value === 'string' && value.includes('-')) {
        return new Date(value).toLocaleString(locale(), {
            dateStyle: 'long',
            timeStyle: value.includes('T') ? 'short' : undefined,
        });
    }
    if (value === undefined) {
        return '';
    }

    return part.component === 'Slider' ? `${String(value)} ${text(part, 'unit')}`.trim() : String(value);
}

interface DrawnFormProps {
    callId: string;
    form: Form;
    sent: FormAnswer[] | undefined;
    onSend: ((question: Outgoing) => void) | undefined;
    /** There is no field for a message under the form. */
    alone?: boolean;
}

export function DrawnForm({ callId, form, sent, onSend, alone = false }: DrawnFormProps) {
    const [values, setValues] = useState(() => start(form));
    const parts = new Map(form.components.map((part) => [part.id, part]));
    const fields = form.components.filter((part) => pathOf(part));

    if (sent) {
        return <Answers answers={sent} />;
    }

    const lacks = fields.find((part) => {
        const value = values[pathOf(part) ?? ''];

        return (
            part.required === true && (value === undefined || value === '' || (Array.isArray(value) && !value.length))
        );
    });

    function submit(event: FormEvent) {
        event.preventDefault();
        const answers = fields
            .map((part) => ({ label: text(part, 'label'), value: shown(part, values[pathOf(part) ?? '']) }))
            .filter((answer) => answer.value !== '');
        if (lacks || answers.length === 0) {
            return;
        }
        onSend?.({
            text: answers.map(({ label, value }) => `${label}: ${value}`).join('\n'),
            files: [],
            form: { call_id: callId, answers },
        });
    }

    function draw(id: string): ReactNode {
        const part = parts.get(id);

        return part && <Part key={id} part={part} parts={form.components} values={values} draw={draw} onSet={set} />;
    }

    function set(path: string, value: Value) {
        setValues((known) => ({ ...known, [path]: value }));
    }

    return (
        <form className="my-1.5 flex flex-col gap-5 rounded-2xl border bg-card p-5" onSubmit={submit}>
            {draw('root')}
            <footer className="flex flex-wrap items-center gap-3 border-t pt-4">
                <Button type="submit" disabled={!onSend || lacks !== undefined}>
                    {form.action || t('Send the answers')}
                </Button>
                <span className="text-[13px] text-muted-foreground">
                    {lacks
                        ? t('Fill in: :name', { name: text(lacks, 'label') })
                        : !alone && t('or answer in your own words below')}
                </span>
            </footer>
        </form>
    );
}

export function Answers({ answers }: { answers: FormAnswer[] }) {
    return (
        <dl className="my-1 w-full max-w-md rounded-2xl bg-accent px-4 py-2.5">
            {answers.map((answer) => (
                <div key={answer.label} className="flex justify-between gap-6 py-1">
                    <dt className="text-muted-foreground">{answer.label}</dt>
                    <dd className="text-end wrap-anywhere">{answer.value}</dd>
                </div>
            ))}
        </dl>
    );
}

interface PartProps {
    part: FormPart;
    parts: FormPart[];
    values: Values;
    draw: (id: string) => ReactNode;
    onSet: (path: string, value: Value) => void;
}

function Part({ part, parts, values, draw, onSet }: PartProps) {
    const inside = [
        ...((part.children as string[] | undefined) ?? []),
        ...(typeof part.child === 'string' ? [part.child] : []),
    ];
    const path = pathOf(part) ?? '';
    const value = values[path];
    const label = text(part, 'label');
    const write = (next: Value) => onSet(path, next);

    switch (part.component) {
        case 'Row':
            return <div className="flex flex-wrap gap-x-6 gap-y-5 [&>*]:min-w-44 [&>*]:flex-1">{inside.map(draw)}</div>;
        case 'Column':
        case 'List':
            return <div className="flex min-w-0 flex-col gap-5">{inside.map(draw)}</div>;
        case 'Card':
            return <div className="rounded-xl border p-4">{inside.map(draw)}</div>;
        case 'Divider':
            return <hr />;
        case 'Text':
            return <Words variant={text(part, 'variant')}>{text(part, 'text')}</Words>;
        case 'Total':
            return <Total part={part} parts={parts} values={values} />;
        case 'CheckBox':
            return (
                <label className="flex min-h-9 items-center gap-3 pointer-coarse:min-h-11">
                    <input
                        type="checkbox"
                        className="size-4.5 shrink-0 accent-brand"
                        checked={value === true}
                        onChange={(event) => write(event.target.checked)}
                    />
                    <span className="flex-1">{label}</span>
                </label>
            );
        case 'ChoicePicker':
            return <Choices part={part} value={value} onChange={write} />;
        case 'Slider':
            return (
                <label className="flex flex-col gap-2">
                    <span className="flex justify-between font-medium">
                        {label}
                        <span className="tabular-nums">{shown(part, value)}</span>
                    </span>
                    <input
                        type="range"
                        className="accent-brand"
                        min={number(part, 'min') ?? 0}
                        max={number(part, 'max') ?? 100}
                        step={number(part, 'step') ?? 1}
                        value={typeof value === 'number' ? value : (number(part, 'min') ?? 0)}
                        onChange={(event) => write(event.target.valueAsNumber)}
                    />
                </label>
            );
        case 'DateTimeInput':
            return (
                <label className="flex flex-col gap-1.5">
                    <span className="font-medium">{label}</span>
                    <Input
                        type={part.enableDate === false ? 'time' : part.enableTime === true ? 'datetime-local' : 'date'}
                        value={typeof value === 'string' ? value : ''}
                        onChange={(event) => write(event.target.value)}
                    />
                </label>
            );
        case 'TextField': {
            const common = {
                dir: 'auto',
                maxLength: 4000,
                placeholder: text(part, 'placeholder') || undefined,
                value: value === undefined ? '' : String(value),
            };

            return (
                <label className="flex flex-col gap-1.5">
                    <span className="font-medium">{label}</span>
                    {part.variant === 'longText' ? (
                        <Textarea {...common} onChange={(event) => write(event.target.value)} />
                    ) : (
                        <Input
                            {...common}
                            type={part.variant === 'number' ? 'number' : 'text'}
                            step="any"
                            onChange={(event) => write(event.target.value)}
                        />
                    )}
                </label>
            );
        }
        default:
            return null;
    }
}

function Words({ variant, children }: { variant: string; children: string }) {
    if (/^h\d$/.test(variant)) {
        return <h3 className="text-base font-semibold tracking-tight">{children}</h3>;
    }

    return <p className={cn(variant === 'caption' && 'text-[13px] text-muted-foreground')}>{children}</p>;
}

function Choices({ part, value, onChange }: { part: FormPart; value: Value; onChange: (value: Value) => void }) {
    const options = optionsOf(part);
    const many = isMany(part);
    const picked = Array.isArray(value) ? value : value === undefined ? [] : [String(value)];
    const plain = options.every(
        (option) => !option.hint && option.amount === undefined && option.label.length <= SHORT,
    );

    if (plain && !many && options.length <= 5) {
        return (
            <div className="flex flex-col items-start gap-2">
                <span className="font-medium">{text(part, 'label')}</span>
                <Segments
                    label={text(part, 'label')}
                    value={picked[0] ?? ''}
                    options={Object.fromEntries(options.map((option) => [option.value, option.label]))}
                    onChange={onChange}
                />
            </div>
        );
    }

    function toggle(option: Option) {
        const rest = picked.filter((known) => known !== option.value);
        onChange(many ? (rest.length === picked.length ? [...picked, option.value] : rest) : option.value);
    }

    return (
        <fieldset className="min-w-0">
            <legend className="mb-2 font-medium">{text(part, 'label')}</legend>
            <div className="grid gap-2 sm:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
                {options.map((option) => (
                    <label
                        key={option.value}
                        className={cn(
                            'flex cursor-pointer items-start gap-3 rounded-xl border px-3.5 py-2.5 has-focus-visible:ring-2 has-focus-visible:ring-ring',
                            picked.includes(option.value) && 'border-brand ring-1 ring-brand',
                        )}
                    >
                        <input
                            type={many ? 'checkbox' : 'radio'}
                            name={part.id}
                            className={many ? 'mt-0.5 size-4 shrink-0 accent-brand' : 'sr-only'}
                            checked={picked.includes(option.value)}
                            onChange={() => toggle(option)}
                        />
                        <span className="min-w-0 flex-1">
                            <span className="flex justify-between gap-3">
                                <span className="font-medium">{option.label}</span>
                                {option.amount !== undefined && (
                                    <span className="text-muted-foreground tabular-nums">
                                        {option.amount.toLocaleString(locale())}
                                    </span>
                                )}
                            </span>
                            {option.hint && (
                                <span className="block text-[13px] text-muted-foreground">{option.hint}</span>
                            )}
                        </span>
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

function Total({ part, parts, values }: Pick<PartProps, 'part' | 'parts' | 'values'>) {
    const total = parts.reduce(
        (sum, field) => {
            const value = values[pathOf(field) ?? ''];
            if (field.component === 'CheckBox') {
                return sum + (value === true ? (number(field, 'amount') ?? 0) : 0);
            }

            return sum + chosen(field, value).reduce((inner, option) => inner + (option.amount ?? 0), 0);
        },
        number(part, 'base') ?? 0,
    );

    return (
        <p aria-live="polite">
            <span className="block text-[13px] text-muted-foreground">{text(part, 'label')}</span>
            <span className="text-2xl font-semibold tracking-tight tabular-nums">
                {`${total.toLocaleString(locale())} ${text(part, 'unit')}`}
            </span>
        </p>
    );
}
