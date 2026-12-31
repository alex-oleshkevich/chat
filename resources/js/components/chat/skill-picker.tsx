import { Link } from '@inertiajs/react';
import { PaperclipIcon, SquareSlashIcon, XIcon } from 'lucide-react';
import {
    useEffect,
    useImperativeHandle,
    useLayoutEffect,
    useRef,
    useState,
    type KeyboardEvent,
    type Ref,
    type ReactNode,
} from 'react';

import { Choice } from '@/components/choice';
import { IconButton } from '@/components/icon-button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { send } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { Skill, SkillField } from '@/types';
import { cn } from 'cn';

const SHOWN = 6;
const LEAST_HEIGHT = 60;

let known: Promise<Skill[]> | undefined;

/** The list is asked for once and again when the person comes back to it. */
export function loadSkills() {
    known = send<Skill[]>('GET', '/skills/list').catch(() => []);

    return known;
}

export interface SkillListHandle {
    /** True when the key was meant for the list. */
    keyDown: (event: KeyboardEvent) => boolean;
}

interface SkillListProps {
    words: string;
    onPick: (skill: Skill) => void;
    onClose: () => void;
    side: 'above' | 'below';
    ref: Ref<SkillListHandle>;
}

export function SkillList({ words, onPick, onClose, side, ref }: SkillListProps) {
    const [skills, setSkills] = useState<Skill[]>();
    const [active, setActive] = useState(0);
    const box = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const form = box.current?.parentElement;
        if (!form) {
            return;
        }
        let around = form.parentElement;
        while (around && getComputedStyle(around).overflowY === 'visible') {
            around = around.parentElement;
        }
        const fit = () => {
            const { top, bottom } = form.getBoundingClientRect();
            const edge = around?.getBoundingClientRect();
            const room = side === 'above' ? top - (edge?.top ?? 0) : (edge?.bottom ?? innerHeight) - bottom;
            box.current!.style.maxHeight = `${Math.max(LEAST_HEIGHT, room - 16)}px`;
        };
        fit();
        addEventListener('resize', fit);

        return () => removeEventListener('resize', fit);
    });
    useEffect(() => {
        void loadSkills().then(setSkills);
    }, []);

    const sought = words.trim().toLowerCase();
    const found = (skills ?? [])
        .filter((skill) => `${skill.title} ${skill.about}`.toLowerCase().includes(sought))
        .slice(0, SHOWN);
    const current = Math.min(active, found.length - 1);

    useImperativeHandle(ref, () => ({
        keyDown(event) {
            if (event.key === 'Escape') {
                onClose();
            } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                const step = event.key === 'ArrowDown' ? 1 : -1;
                const next = (current + step + found.length) % Math.max(1, found.length);
                setActive(next);
                box.current?.querySelectorAll('[role=option]')[next]?.scrollIntoView({ block: 'nearest' });
            } else if ((event.key === 'Enter' || event.key === 'Tab') && found[current]) {
                onPick(found[current]);
            } else {
                return false;
            }
            event.preventDefault();

            return true;
        },
    }));

    if (!skills || (found.length === 0 && skills.length > 0)) {
        return null;
    }

    return (
        <div
            ref={box}
            data-picker
            className={cn(
                'absolute inset-x-0 z-20 overflow-y-auto overscroll-contain rounded-3xl bg-popover p-2 shadow-composer',
                side === 'above' ? 'bottom-full mb-2' : 'top-full mt-2',
            )}
        >
            {skills.length === 0 ? (
                <p className="px-3 py-2 text-muted-foreground">
                    {t('You have no skills yet.')}{' '}
                    <Link
                        href="/skills"
                        className="font-medium text-brand pointer-coarse:inline-block pointer-coarse:leading-10"
                    >
                        {t('Take a ready one')}
                    </Link>
                </p>
            ) : (
                <ul role="listbox" aria-label={t('Skills')}>
                    {found.map((skill, index) => (
                        <li
                            key={skill.uid}
                            role="option"
                            aria-selected={index === current}
                            className={cn(
                                'flex cursor-pointer items-center gap-3 rounded-2xl px-3 py-2 pointer-coarse:min-h-11',
                                index === current && 'bg-accent',
                            )}
                            onPointerMove={() => setActive(index)}
                            onMouseDown={(event) => {
                                event.preventDefault();
                                onPick(skill);
                            }}
                        >
                            <SquareSlashIcon className="size-4 shrink-0" />
                            <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium">{skill.title}</span>
                                <span className="block truncate text-[13px] text-muted-foreground">{skill.about}</span>
                            </span>
                            {!skill.mine && <span className="text-[13px] text-muted-foreground">{skill.author}</span>}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

export type Filled = Record<string, string>;

/** What still has to be filled in before the start. */
export function missing(fields: SkillField[], filled: Filled, files: number) {
    return fields.find(
        (field) => field.required && (field.kind === 'file' ? files === 0 : !filled[field.label]?.trim()),
    );
}

export function toWords(fields: SkillField[], filled: Filled) {
    return fields
        .filter((field) => filled[field.label]?.trim())
        .map((field) => `${field.label}: ${filled[field.label].trim()}`)
        .join('\n');
}

interface SkillFormProps {
    skill: Skill;
    filled: Filled;
    onFill: (filled: Filled) => void;
    onAttach: () => void;
    onClose: () => void;
}

export function SkillForm({ skill, filled, onFill, onAttach, onClose }: SkillFormProps) {
    return (
        <section data-skill className="flex flex-col gap-2.5 pe-1.5" aria-label={skill.title}>
            <header className="flex items-center gap-2">
                <span className="flex h-8 items-center gap-2 rounded-lg bg-brand-soft px-2.5 font-medium text-brand">
                    <SquareSlashIcon className="size-4" />
                    {skill.title}
                </span>
                <IconButton type="button" label={t('Without the skill')} onClick={onClose}>
                    <XIcon />
                </IconButton>
            </header>
            <div className="max-h-[40dvh] overflow-y-auto p-0.5">
                <SkillFields fields={skill.fields} filled={filled} onFill={onFill} onAttach={onAttach} autoFocus />
            </div>
        </section>
    );
}

interface SkillFieldsProps {
    fields: SkillField[];
    filled: Filled;
    onFill: (filled: Filled) => void;
    onAttach?: () => void;
    autoFocus?: boolean;
    /** Takes the place of the button of a file field, where every field keeps its own files. */
    fileField?: (field: SkillField) => ReactNode;
}

export function SkillFields({ fields, filled, onFill, onAttach, autoFocus = false, fileField }: SkillFieldsProps) {
    const fill = (field: SkillField, value: string) => onFill({ ...filled, [field.label]: value });

    return (
        <div className="grid gap-2.5 sm:grid-cols-2">
            {fields.map((field, index) => {
                // A label around the chips of the chosen files would press the first button in it.
                const Box = field.kind === 'file' && fileField ? 'div' : 'label';

                return (
                    <Box
                        key={field.label}
                        className={cn('flex flex-col gap-1', field.kind === 'text' && 'sm:col-span-2')}
                    >
                        <span className="flex justify-between gap-2 text-[13px]">
                            <span className="font-medium">{field.label}</span>
                            {!field.required && <span className="text-muted-foreground">{t('can be skipped')}</span>}
                        </span>
                        {field.kind === 'file' && fileField?.(field)}
                        {field.kind === 'file' && !fileField && (
                            <button
                                type="button"
                                autoFocus={autoFocus && index === 0}
                                className="flex h-10 items-center gap-2 rounded-lg border border-dashed px-3 text-muted-foreground hover:bg-accent"
                                onClick={onAttach}
                            >
                                <PaperclipIcon className="size-4" />
                                {t('Choose or drop here')}
                            </button>
                        )}
                        {field.kind === 'line' && (
                            <Input
                                autoFocus={autoFocus && index === 0}
                                dir="auto"
                                value={filled[field.label] ?? ''}
                                onChange={(event) => fill(field, event.target.value)}
                            />
                        )}
                        {field.kind === 'text' && (
                            <Textarea
                                autoFocus={autoFocus && index === 0}
                                dir="auto"
                                className="max-h-60 min-h-20"
                                value={filled[field.label] ?? ''}
                                onChange={(event) => fill(field, event.target.value)}
                            />
                        )}
                        {field.kind === 'choice' && (
                            <Choice
                                label={field.label}
                                className="w-full"
                                value={filled[field.label] ?? ''}
                                options={Object.fromEntries(field.options.map((option) => [option, option]))}
                                onChange={(value) => fill(field, value)}
                            />
                        )}
                    </Box>
                );
            })}
        </div>
    );
}
