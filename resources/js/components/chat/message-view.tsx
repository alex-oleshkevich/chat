import { Menu } from '@base-ui/react/menu';
import {
    CheckIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    CopyIcon,
    FileDownIcon,
    GlobeIcon,
    PencilIcon,
    RefreshCwIcon,
    SquareSlashIcon,
    TriangleAlertIcon,
} from 'lucide-react';
import { memo, useCallback, useState, type KeyboardEvent } from 'react';

import { FileChip } from '@/components/chat/attachments';
import { Markdown } from '@/components/chat/markdown';
import { ArtifactCards, Pictures } from '@/components/chat/produced';
import { Receipt } from '@/components/chat/receipt';
import { Steps } from '@/components/chat/steps';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { t, tn } from '@/lib/i18n';
import type { ArtifactLink, FileCard, Message } from '@/types';

const LONG_QUESTION = 1400;

export const retryMenu = Menu.createHandle<number>();

interface MessageViewProps {
    chatUid: string;
    onSource: (messageId: number, number: number, sentence: string) => void;
    onArtifact: (link: ArtifactLink) => void;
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

export function QuestionFiles({ files }: { files: FileCard[] }) {
    if (files.length === 0) {
        return null;
    }

    return (
        <div className="flex flex-wrap justify-end gap-2">
            {files.map((file) => (
                <a key={file.uid} href={`/files/${file.uid}`} target="_blank" rel="noreferrer" title={file.name}>
                    <FileChip file={file} />
                </a>
            ))}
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
            {message.skill && (
                <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                    <SquareSlashIcon className="size-3.5" />
                    {message.skill}
                </span>
            )}
            <QuestionFiles files={message.files} />
            {message.content !== '' && <Bubble text={message.content} />}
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

export function Answer(props: MessageViewProps) {
    const { chatUid, message, thinking, busy, onOpenVersion, onRetry, onSource, onArtifact } = props;
    const growing = message.status === 'streaming';
    const working = message.steps.some((step) => step.status === 'running');
    const cite = useCallback(
        (number: number, sentence: string) => onSource(message.id, number, sentence),
        [onSource, message.id],
    );

    return (
        <div className="flex flex-col gap-1.5">
            <Steps steps={message.steps} growing={growing} />
            {message.content !== '' && (
                <Markdown
                    text={message.content}
                    growing={growing}
                    onCite={message.sources.length > 0 ? cite : undefined}
                />
            )}
            <Pictures files={message.files} />
            <ArtifactCards links={message.artifacts} onOpen={onArtifact} />
            {growing && !working && (message.content === '' || thinking) && <Thinking deep={thinking} />}
            {!growing && <Ending message={message} busy={busy} onRetry={onRetry} />}
            {!growing && (
                <div className="flex flex-wrap items-center gap-x-4">
                    <Receipt message={message} />
                    {message.sources.length > 0 && (
                        <button
                            type="button"
                            className="flex h-8 items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground"
                            onClick={() => onSource(message.id, message.sources[0].number, '')}
                        >
                            <GlobeIcon className="size-3.5" />
                            {tn(message.sources.length, ':count source', ':count sources')}
                        </button>
                    )}
                    <div className="ms-auto flex items-center text-muted-foreground">
                        <Versions message={message} busy={busy} onOpen={onOpenVersion} />
                        {message.content !== '' && <CopyButton text={message.content} />}
                        {message.content !== '' && <SaveMenu base={`/c/${chatUid}/messages/${message.id}/download`} />}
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

export function SaveMenu({ base }: { base: string }) {
    const formats = { pdf: 'PDF', docx: 'Word', md: 'Markdown' };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <IconButton label={t('Save as a file')}>
                        <FileDownIcon />
                    </IconButton>
                }
            />
            <DropdownMenuContent align="end" className="w-40">
                {Object.entries(formats).map(([format, name]) => (
                    <DropdownMenuItem key={format} render={<a href={`${base}?format=${format}`} download />}>
                        {name}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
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
