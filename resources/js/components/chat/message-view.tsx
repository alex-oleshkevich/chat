import { Menu } from '@base-ui/react/menu';
import {
    CheckIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    CopyIcon,
    FileDownIcon,
    GlobeIcon,
    MousePointerClickIcon,
    PencilIcon,
    RefreshCwIcon,
    SparklesIcon,
    SquareSlashIcon,
    TriangleAlertIcon,
} from 'lucide-react';
import { lazy, memo, Suspense, useCallback, useState, type KeyboardEvent } from 'react';

import { StepCards } from '@/components/cards';
import { AskCard } from '@/components/chat/ask-card';
import { FileChip } from '@/components/chat/attachments';
import { DepthNote } from '@/components/chat/depth';
import { Bubble } from '@/components/chat/bubble';
import { Answers, DrawnForm } from '@/components/chat/drawn-form';
import { Markdown } from '@/components/chat/markdown';
import { ArtifactCards, MadeFiles, OrderedVideos, Pictures } from '@/components/chat/produced';
import { Steps } from '@/components/chat/steps';
import { ReadAloudButton, SpeechBar } from '@/components/chat/voice';
import { Monogram } from '@/components/sidebar';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Textarea } from '@/components/ui/textarea';
import { copyAnswer } from '@/lib/copy';
import { shortDate, t, tn } from '@/lib/i18n';
import type { ArtifactLink, FileCard, FormAnswer, Message, Outgoing } from '@/types';

const ServiceScreen = lazy(() => import('@/components/chat/service-screen'));

export const retryMenu = Menu.createHandle<{
    id: number;
    /** The model that has just failed. */
    except?: string | null;
}>();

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
    onForm?: (question: Outgoing) => void;
    sent?: FormAnswer[];
    room?: boolean;
    mine?: boolean;
    reader?: boolean;
    /** Only the result: without the way to it and the name of the model. */
    plain?: boolean;
}

export const MessageView = memo(function MessageView(props: MessageViewProps) {
    return props.message.role === 'user' ? <UserMessage {...props} /> : <Answer {...props} />;
});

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

export function PointedPart({ pointed }: { pointed?: Message['pointed'] }) {
    if (!pointed?.name) {
        return null;
    }

    return (
        <span
            title={pointed.title}
            className="flex max-w-[min(540px,88%)] items-center gap-1.5 text-[13px] text-muted-foreground"
        >
            <MousePointerClickIcon className="size-3.5 shrink-0" />
            <span className="truncate">{pointed.name}</span>
        </span>
    );
}

function UserMessage({ message, busy, onOpenVersion, onEdit, room, mine = true, reader }: MessageViewProps) {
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

    if (room && !mine) {
        return (
            <div className="flex items-start gap-3">
                <Monogram name={message.author ?? '?'} round />
                <div className="flex min-w-0 flex-1 flex-col items-start gap-1">
                    <p className="text-[13px] text-muted-foreground">
                        <span className="me-2 text-sm font-medium text-foreground">{message.author}</span>
                        {shortDate(message.created_at)}
                    </p>
                    <QuestionFiles files={message.files} />
                    <PointedPart pointed={message.pointed} />
                    {message.form ? (
                        <Answers answers={message.form.answers} />
                    ) : (
                        message.content !== '' && <Bubble text={message.content} />
                    )}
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
            <DepthNote depth={message.depth} />
            <QuestionFiles files={message.files} />
            <PointedPart pointed={message.pointed} />
            {message.form ? (
                <Answers answers={message.form.answers} />
            ) : (
                message.content !== '' && <Bubble text={message.content} />
            )}
            <div className="flex h-8 items-center text-muted-foreground opacity-0 transition-opacity group-focus-within/question:opacity-100 group-hover/question:opacity-100 has-[[data-versions]]:opacity-100 pointer-coarse:opacity-100">
                <Versions message={message} busy={busy} onOpen={onOpenVersion} />
                <CopyButton onCopy={() => navigator.clipboard.writeText(message.content)} />
                {mine && !reader && (
                    <IconButton label={t('Edit')} disabled={busy} onClick={() => setDraft(message.content)}>
                        <PencilIcon />
                    </IconButton>
                )}
            </div>
        </div>
    );
}

export function Answer(props: MessageViewProps) {
    const {
        chatUid,
        message,
        thinking,
        busy,
        onOpenVersion,
        onRetry,
        onSource,
        onArtifact,
        onForm,
        sent,
        reader,
        plain,
    } = props;
    const base = `/c/${chatUid}/messages/${message.id}`;
    const growing = message.status === 'streaming';
    const busySteps = message.steps.filter((step) => step.status === 'running' || step.status === 'asking');
    const formComes = busySteps.some((step) => step.tool === 'show_form');
    const working = busySteps.length > 0 && !formComes;
    const cite = useCallback(
        (number: number, sentence: string) => onSource(message.id, number, sentence),
        [onSource, message.id],
    );

    return (
        <div className="flex flex-col gap-2.5">
            {!plain && <Steps steps={message.steps} growing={growing} />}
            {message.content !== '' && (
                <Markdown
                    text={message.content}
                    growing={growing}
                    onCite={message.sources.length > 0 ? cite : undefined}
                />
            )}
            <Pictures files={message.files} />
            <MadeFiles files={message.files} />
            <OrderedVideos videos={message.videos} />
            <ArtifactCards links={message.artifacts} onOpen={onArtifact} />
            {message.screens.map((link) => (
                <Suspense key={link.call_id} fallback={<div className="h-80 rounded-2xl bg-muted" />}>
                    <ServiceScreen link={link} base={base} />
                </Suspense>
            ))}
            <StepCards steps={message.steps} messageId={message.id} />
            {message.steps.map(
                (step) =>
                    step.detail?.form && (
                        <DrawnForm
                            key={step.call_id}
                            callId={step.call_id}
                            form={step.detail.form}
                            sent={sent}
                            onSend={growing ? undefined : onForm}
                        />
                    ),
            )}
            {growing &&
                message.steps.map(
                    (step) => step.status === 'asking' && <AskCard key={step.call_id} step={step} base={base} />,
                )}
            {growing && !working && (message.content === '' || thinking || formComes) && <Thinking deep={thinking} />}
            {!growing && <Ending message={message} busy={busy} reader={reader} onRetry={onRetry} />}
            {!growing && (
                <div className="flex flex-wrap items-center gap-x-4">
                    {!plain && (
                        <span className="flex h-8 min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
                            <SparklesIcon className="size-3.5 shrink-0" />
                            <span className="truncate">
                                {message.stands_in_for && message.status !== 'failed'
                                    ? t(':model answered, :other was silent', {
                                          model: message.model_name ?? '',
                                          other: message.stands_in_for,
                                      })
                                    : message.model_name}
                            </span>
                        </span>
                    )}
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
                        {message.content !== '' && (
                            <CopyButton onCopy={() => copyAnswer(message.content, message.sources)} />
                        )}
                        {message.content !== '' && <ReadAloudButton url={`${base}/voice`} />}
                        {message.content !== '' && <SaveMenu base={`${base}/download`} />}
                        {!reader && (
                            <Menu.Trigger
                                handle={retryMenu}
                                payload={{ id: message.id }}
                                disabled={busy}
                                render={
                                    <IconButton label={t('Another answer')}>
                                        <RefreshCwIcon />
                                    </IconButton>
                                }
                            />
                        )}
                    </div>
                </div>
            )}
            {!growing && <SpeechBar url={`${base}/voice`} />}
            {message.summary && (
                <details className="group/summary mt-3 border-t pt-1 text-[13px] text-muted-foreground">
                    <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 hover:text-foreground pointer-coarse:min-h-11">
                        <ChevronRightIcon className="size-3.5 shrink-0 transition-transform group-open/summary:rotate-90" />
                        {t('This chat is long, so the model goes on with a summary of what is above')}
                    </summary>
                    <div className="ps-5 pb-2">
                        <Markdown text={message.summary} growing={false} />
                    </div>
                </details>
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
        case 'used_up':
            return t('This answer took all it may spend, so it stopped here.');
        case 'no_credit':
            return t('Models do not answer because of a problem on our side. Your question is kept, try again later.');
        case 'provider_down':
            return t('The model does not respond. Try again or choose another one.');
        default:
            return t('This model is not available right now. Choose another one.');
    }
}

function Ending({ message, busy, reader, onRetry }: Pick<MessageViewProps, 'message' | 'busy' | 'reader' | 'onRetry'>) {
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
            {failed && !reader && (
                <div className="flex flex-wrap gap-2 text-foreground">
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => onRetry(message.id)}>
                        {t('Try again')}
                    </Button>
                    <Menu.Trigger
                        handle={retryMenu}
                        payload={{ id: message.id, except: message.model_name }}
                        disabled={busy}
                        render={<Button variant="outline" size="sm" />}
                    >
                        {t('Ask another model')}
                    </Menu.Trigger>
                </div>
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

function CopyButton({ onCopy }: { onCopy: () => Promise<void> }) {
    const [copied, setCopied] = useState(false);

    async function copy() {
        await onCopy();
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    }

    return (
        <IconButton label={copied ? t('Copied') : t('Copy')} onClick={copy}>
            {copied ? <CheckIcon className="text-brand" /> : <CopyIcon />}
        </IconButton>
    );
}
