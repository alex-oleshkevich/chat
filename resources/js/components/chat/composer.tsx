import { ArrowUpIcon, PlusIcon, SquareIcon, XIcon } from 'lucide-react';
import {
    memo,
    useEffect,
    useImperativeHandle,
    useRef,
    useState,
    type KeyboardEvent,
    type ReactNode,
    type Ref,
} from 'react';

import { ModelPicker } from '@/components/chat/model-picker';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { money, t } from '@/lib/i18n';
import { estimate, tokensIn } from '@/lib/price';
import { drafts, usePreference } from '@/lib/storage';
import type { Model } from '@/types';

const DRAFT_DELAY = 300;
const PRICE_STEP = 100;

export interface ComposerHandle {
    focus: () => void;
    put: (text: string) => void;
}

interface ComposerProps {
    draftKey: string;
    models: Model[];
    modelId: number | null;
    onModelChange: (id: number) => void;
    tokensBefore: number;
    onSend: (text: string) => void;
    answering?: boolean;
    onStop?: () => unknown;
    disabled?: boolean;
    children?: ReactNode;
    ref?: Ref<ComposerHandle>;
}

function summarize(text: string) {
    return { empty: text.trim() === '', tokens: Math.ceil(tokensIn(text) / PRICE_STEP) * PRICE_STEP };
}

const touch = matchMedia('(pointer: coarse)');

export const Composer = memo(function Composer(props: ComposerProps) {
    const { draftKey, models, modelId, tokensBefore, onSend, answering = false, disabled = false } = props;
    // The text lives in the field itself: a letter must not cost a render.
    const [summary, setSummary] = useState(() => summarize(drafts.read(draftKey)));
    const [enterKey] = usePreference<'send' | 'newline'>('enter', 'send');
    const input = useRef<HTMLTextAreaElement>(null);
    const draftTimer = useRef(0);

    const model = models.find((candidate) => candidate.id === modelId);
    const tokens = tokensBefore + summary.tokens;
    const canSend = !summary.empty && model !== undefined && !disabled;

    function noteChange() {
        const text = input.current?.value ?? '';
        const next = summarize(text);
        if (next.empty !== summary.empty || next.tokens !== summary.tokens) {
            setSummary(next);
        }
        clearTimeout(draftTimer.current);
        draftTimer.current = window.setTimeout(() => drafts.write(draftKey, text), DRAFT_DELAY);
    }

    useEffect(() => {
        const field = input.current;

        return () => {
            clearTimeout(draftTimer.current);
            drafts.write(draftKey, field?.value ?? '');
        };
    }, [draftKey]);

    useImperativeHandle(props.ref, () => ({
        focus: () => input.current?.focus(),
        put(next) {
            const field = input.current;
            if (field) {
                field.value = field.value.trim() ? `${next}\n\n${field.value}` : next;
                field.focus();
                noteChange();
            }
        },
    }));

    const handle = {
        submit: () => {
            const field = input.current;
            const text = field?.value.trim();
            if (!field || !text || !canSend) {
                return;
            }
            field.value = '';
            noteChange();
            drafts.write(draftKey, '');
            onSend(text);
        },
        keyDown: (event: KeyboardEvent) => {
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey) {
                return;
            }
            const withModifier = event.ctrlKey || event.metaKey;
            if (withModifier || (enterKey === 'send' && !touch.matches)) {
                event.preventDefault();
                handle.submit();
            }
        },
    };

    return (
        <form
            className="flex flex-col gap-2 rounded-4xl bg-card pt-3.5 pr-2.5 pb-2.5 pl-4 shadow-composer"
            onSubmit={(event) => {
                event.preventDefault();
                handle.submit();
            }}
        >
            <textarea
                ref={input}
                autoFocus={!touch.matches}
                rows={1}
                dir="auto"
                defaultValue={drafts.read(draftKey)}
                disabled={disabled}
                aria-label={t('Message')}
                placeholder={answering ? t('Write on, the question will wait in line') : t('Ask or set a task')}
                className="field-sizing-content max-h-[40dvh] min-h-7 w-full resize-none bg-transparent pr-1.5 text-base leading-normal outline-none placeholder:text-muted-foreground"
                onChange={noteChange}
                onKeyDown={handle.keyDown}
            />
            <div className="flex items-center justify-end gap-1.5">
                {props.children}
                <span className="flex-1" />
                <ModelPicker models={models} value={modelId} tokens={tokens} onChange={props.onModelChange} />
                {model && (
                    <span
                        className="px-1 text-[13px] whitespace-nowrap text-muted-foreground tabular-nums"
                        title={t('Approximate price of the next answer')}
                    >
                        ≈ {money(estimate(model, tokens))}
                    </span>
                )}
                {answering && (
                    <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={props.onStop}>
                        <SquareIcon className="size-3! fill-current" />
                        {t('Stop')}
                    </Button>
                )}
                {(!answering || canSend) && (
                    <Button
                        type="submit"
                        variant="brand"
                        size={answering ? 'sm' : 'icon'}
                        className="rounded-full"
                        disabled={!canSend}
                        aria-label={answering ? t('Add to the line') : t('Send')}
                    >
                        {answering ? <PlusIcon /> : <ArrowUpIcon />}
                        {answering && t('In line')}
                    </Button>
                )}
            </div>
        </form>
    );
});

interface QueueProps {
    questions: string[];
    paused: boolean;
    onEdit: (index: number) => void;
    onRemove: (index: number) => void;
    onResume: () => void;
}

export function Queue({ questions, paused, onEdit, onRemove, onResume }: QueueProps) {
    if (questions.length === 0) {
        return null;
    }

    return (
        <section className="mx-4 -mb-5 rounded-t-2xl bg-muted px-4 pt-2.5 pb-7 text-[13.5px]">
            <header className="flex h-7 items-center justify-between gap-3">
                <h2 className="font-medium">{t('Next in line')}</h2>
                {paused ? (
                    <Button variant="outline" size="xs" onClick={onResume}>
                        {t('Continue')}
                    </Button>
                ) : (
                    <span className="truncate text-muted-foreground">{t('one by one, Stop pauses them')}</span>
                )}
            </header>
            <ol className="max-h-36 overflow-y-auto">
                {questions.map((question, index) => (
                    <li key={`${index}-${question}`} className="flex items-center gap-1">
                        <button
                            type="button"
                            className="min-w-0 flex-1 truncate rounded-md py-1.5 text-start"
                            title={t('Edit')}
                            onClick={() => onEdit(index)}
                        >
                            {question}
                        </button>
                        <IconButton label={t('Remove from the line')} onClick={() => onRemove(index)}>
                            <XIcon />
                        </IconButton>
                    </li>
                ))}
            </ol>
        </section>
    );
}
