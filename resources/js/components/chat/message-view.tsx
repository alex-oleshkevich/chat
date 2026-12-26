import { Menu } from '@base-ui/react/menu';
import {
    CheckIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    CopyIcon,
    PencilIcon,
    RefreshCwIcon,
    TriangleAlertIcon,
} from 'lucide-react';
import { memo, useState, type KeyboardEvent } from 'react';

import { Markdown } from '@/components/chat/markdown';
import { Receipt } from '@/components/chat/receipt';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { t } from '@/lib/i18n';
import type { Message } from '@/types';

const LONG_QUESTION = 1400;

export const retryMenu = Menu.createHandle<number>();

interface MessageViewProps {
    message: Message;
    thinking: boolean;
    busy: boolean;
    onOpenVersion: (id: number) => void;
    onEdit: (id: number, text: string) => void;
    onRetry: (id: number) => void;
}

export const MessageView = memo(function MessageView(props: MessageViewProps) {
    return props.message.role === 'user' ? <UserMessage {...props} /> : <Answer {...props} />;
});

export function Bubble({ text }: { text: string }) {
    const [whole, setWhole] = useState(false);
    const long = text.length > LONG_QUESTION;

    return (
        <div
            dir="auto"
            className="max-w-[min(540px,88%)] rounded-3xl bg-accent px-4 py-2.5 text-[15.5px] leading-normal wrap-anywhere whitespace-pre-wrap"
        >
            {long && !whole ? `${text.slice(0, LONG_QUESTION)}…` : text}
            {long && (
                <button type="button" className="mt-1 block font-medium text-brand" onClick={() => setWhole(!whole)}>
                    {whole ? t('Show less') : t('Show all')}
                </button>
            )}
        </div>
    );
}

function UserMessage({ message, busy, onOpenVersion, onEdit }: MessageViewProps) {
    const [draft, setDraft] = useState<string>();

    if (draft !== undefined) {
        const handle = {
            submit: () => {
                if (draft.trim() && !busy) {
                    onEdit(message.id, draft.trim());
                    setDraft(undefined);
                }
            },
            keyDown: (event: KeyboardEvent) => {
                if (event.key === 'Escape') {
                    setDraft(undefined);
                }
                if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                    handle.submit();
                }
            },
        };

        return (
            <div className="flex flex-col gap-2">
                <Textarea
                    autoFocus
                    dir="auto"
                    aria-label={t('Edit the question')}
                    className="max-h-[50dvh] text-base"
                    value={draft}
                    onChange={(event) => setDraft(event.target.value)}
                    onKeyDown={handle.keyDown}
                />
                <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => setDraft(undefined)}>
                        {t('Cancel')}
                    </Button>
                    <Button disabled={busy || !draft.trim()} onClick={handle.submit}>
                        {t('Ask again')}
                    </Button>
                </div>
            </div>
        );
    }

    return (
        <div className="group/question -mb-3 flex flex-col items-end gap-1">
            <Bubble text={message.content} />
            <div className="flex h-8 items-center text-muted-foreground opacity-0 transition-opacity group-focus-within/question:opacity-100 group-hover/question:opacity-100 has-[[data-versions]]:opacity-100 pointer-coarse:opacity-100">
                <Versions message={message} busy={busy} onOpen={onOpenVersion} />
                <CopyButton text={message.content} />
                <IconButton label={t('Edit')} disabled={busy} onClick={() => setDraft(message.content)}>
                    <PencilIcon />
                </IconButton>
            </div>
        </div>
    );
}

function Answer({ message, thinking, busy, onOpenVersion, onRetry }: MessageViewProps) {
    const growing = message.status === 'streaming';

    return (
        <div className="flex flex-col gap-1.5">
            {message.content !== '' && <Markdown text={message.content} growing={growing} />}
            {growing && (message.content === '' || thinking) && <Thinking deep={thinking} />}
            {!growing && <Ending message={message} busy={busy} onRetry={onRetry} />}
            {!growing && (
                <div className="flex flex-wrap items-center gap-x-4">
                    <Receipt message={message} />
                    <div className="ms-auto flex items-center text-muted-foreground">
                        <Versions message={message} busy={busy} onOpen={onOpenVersion} />
                        {message.content !== '' && <CopyButton text={message.content} />}
                        <Menu.Trigger
                            handle={retryMenu}
                            payload={message.id}
                            disabled={busy}
                            render={
                                <IconButton label={t('Another answer')}>
                                    <RefreshCwIcon />
                                </IconButton>
                            }
                        />
                    </div>
                </div>
            )}
        </div>
    );
}

export function Thinking({ deep = false }: { deep?: boolean }) {
    return (
        <p role="status" className="flex h-7 items-center gap-2 text-muted-foreground">
            <span aria-hidden className="thinking flex gap-1">
                <i />
                <i />
                <i />
            </span>
            {deep ? t('Thinking it over') : <span className="sr-only">{t('The answer is coming')}</span>}
        </p>
    );
}

function problem(message: Message) {
    switch (message.status) {
        case 'stopped':
            return t('Stopped.');
        case 'truncated':
            return t('The answer reached the length limit of this model. Ask it to continue.');
        case 'interrupted':
            return t('The answer was interrupted on our side.');
        case 'failed':
            break;
        default:
            return null;
    }

    switch (message.error_code) {
        case 'rate_limited':
            return t('This model is busy right now. Try again in a minute or choose another one.');
        case 'refused':
            return t('The model declined to answer this.');
        case 'empty':
            return t('The model returned nothing.');
        case 'request_rejected':
            return t('This model could not take the request. The chat may be too long for it.');
        case 'provider_down':
            return t('The model does not respond. Try again or choose another one.');
        default:
            return t('This model is not available right now. Choose another one.');
    }
}

function Ending({ message, busy, onRetry }: Pick<MessageViewProps, 'message' | 'busy' | 'onRetry'>) {
    const text = problem(message);
    if (!text) {
        return null;
    }
    const failed = message.status === 'failed' || message.status === 'interrupted';

    return (
        <div
            role={failed ? 'alert' : undefined}
            className={
                failed
                    ? 'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-destructive-soft px-4 py-2.5 text-destructive'
                    : 'text-muted-foreground'
            }
        >
            {failed && <TriangleAlertIcon className="size-4 shrink-0" />}
            <p className="min-w-0 flex-1">{text}</p>
            {failed && (
                <Button
                    variant="outline"
                    size="sm"
                    className="text-foreground"
                    disabled={busy}
                    onClick={() => onRetry(message.id)}
                >
                    {t('Try again')}
                </Button>
            )}
        </div>
    );
}

interface VersionsProps {
    message: Message;
    busy: boolean;
    onOpen: (id: number) => void;
}

function Versions({ message, busy, onOpen }: VersionsProps) {
    const { versions, id } = message;
    if (versions.length < 2) {
        return null;
    }
    const index = versions.indexOf(id);

    return (
        <span data-versions className="flex items-center text-[13px] tabular-nums">
            <IconButton
                label={t('Previous version')}
                disabled={busy || index === 0}
                onClick={() => onOpen(versions[index - 1])}
            >
                <ChevronLeftIcon />
            </IconButton>
            {t(':number of :total', { number: index + 1, total: versions.length })}
            <IconButton
                label={t('Next version')}
                disabled={busy || index === versions.length - 1}
                onClick={() => onOpen(versions[index + 1])}
            >
                <ChevronRightIcon />
            </IconButton>
        </span>
    );
}

function CopyButton({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);

    async function copy() {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    }

    return (
        <IconButton label={copied ? t('Copied') : t('Copy')} onClick={copy}>
            {copied ? <CheckIcon className="text-brand" /> : <CopyIcon />}
        </IconButton>
    );
}
