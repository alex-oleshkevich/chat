import type { LucideIcon } from 'lucide-react';
import { Redo2Icon, Undo2Icon } from 'lucide-react';
import type { ReactNode } from 'react';

import { IconButton } from '@/components/icon-button';
import { t } from '@/lib/i18n';
import { isInsideApp } from '@/lib/installed';
import { cn } from 'cn';

interface StudioProps {
    title: string;
    /** The way out. */
    lead: ReactNode;
    /** What is done to the whole work. */
    tools?: ReactNode;
    actions: ReactNode;
    rail?: ReactNode;
    panel: ReactNode;
    dock: ReactNode;
    children: ReactNode;
}

/** The frame of an editor: the work in the middle, its tools around it. */
export function Studio({ title, lead, tools, actions, rail, panel, dock, children }: StudioProps) {
    return (
        <>
            <header className="flex min-h-14 shrink-0 items-center gap-2 border-b px-3">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                    {lead}
                    {!isInsideApp && (
                        <h1 className="truncate text-[15px] font-semibold tracking-tight max-sm:sr-only">{title}</h1>
                    )}
                </div>
                <div className="flex items-center gap-1">{tools}</div>
                <div className="flex flex-1 items-center justify-end gap-2">{actions}</div>
            </header>
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
                {rail}
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <div className="relative min-h-0 flex-1 overflow-hidden bg-canvas">{children}</div>
                    <div className="shrink-0 border-t">{dock}</div>
                </div>
                <aside
                    aria-label={t('Settings')}
                    className="flex max-h-[38dvh] shrink-0 flex-col overflow-y-auto border-t lg:max-h-none lg:w-74 lg:border-s lg:border-t-0"
                >
                    {panel}
                </aside>
            </div>
        </>
    );
}

interface RailProps<T extends string> {
    value: T;
    /** Groups stand apart from each other. */
    groups: [T, string, LucideIcon][][];
    onChange: (value: T) => void;
}

export function Rail<T extends string>({ value, groups, onChange }: RailProps<T>) {
    return (
        <div
            role="group"
            aria-label={t('Tools')}
            className="order-last flex shrink-0 gap-1 overflow-x-auto border-t p-2 lg:order-none lg:w-23 lg:flex-col lg:border-e lg:border-t-0"
        >
            {groups.map((group, place) =>
                group.map(([name, title, Icon], index) => (
                    <button
                        key={name}
                        type="button"
                        aria-pressed={value === name}
                        className={cn(
                            'flex w-19 shrink-0 flex-col items-center gap-1 rounded-xl py-2 text-xs text-muted-foreground hover:bg-hover hover:text-foreground',
                            value === name &&
                                'bg-brand-soft font-medium text-brand hover:bg-brand-soft hover:text-brand',
                            place > 0 && index === 0 && 'max-lg:ms-3 lg:mt-3',
                        )}
                        onClick={() => onChange(name)}
                    >
                        <Icon className="size-5" />
                        <span className="max-w-full truncate px-0.5">{title}</span>
                    </button>
                )),
            )}
        </div>
    );
}

interface StepsBackProps {
    canUndo: boolean;
    canRedo: boolean;
    undo: () => void;
    redo: () => void;
}

export function StepsBack({ canUndo, canRedo, undo, redo }: StepsBackProps) {
    return (
        <>
            <IconButton label={t('Undo')} disabled={!canUndo} onClick={undo}>
                <Undo2Icon />
            </IconButton>
            <IconButton label={t('Redo')} disabled={!canRedo} onClick={redo}>
                <Redo2Icon />
            </IconButton>
        </>
    );
}

export function Part({ title, about, children }: { title: string; about?: string; children?: ReactNode }) {
    return (
        <section className="flex flex-col gap-3.5 border-b p-4 last:border-b-0">
            <div>
                <h2 className="font-semibold tracking-tight">{title}</h2>
                {about && <p className="text-[13px] text-muted-foreground">{about}</p>}
            </div>
            {children}
        </section>
    );
}
