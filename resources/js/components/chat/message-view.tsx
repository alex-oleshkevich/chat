import { Menu } from '@base-ui/react/menu';
import { Link } from '@inertiajs/react';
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
    RepeatIcon,
    SparklesIcon,
    SquareSlashIcon,
    TelescopeIcon,
    TriangleAlertIcon,
} from 'lucide-react';
import { lazy, memo, Suspense, useCallback, useState, type KeyboardEvent } from 'react';
import { toast } from 'sonner';

import { StepCards } from '@/components/cards';
import { AskCard } from '@/components/chat/ask-card';
import { DepthNote } from '@/components/chat/depth';
import { Bubble, QuestionFiles, Thinking } from '@/components/chat/bubble';
import { Answers, DrawnForm } from '@/components/chat/drawn-form';
import { ForkMenu, Forks, type ForkKind } from '@/components/chat/fork';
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
import { dayTime } from '@/lib/cadence';
import { copyAnswer } from '@/lib/copy';
import { shortDate, t, tn } from '@/lib/i18n';
import { reason, send } from '@/lib/http';
import { linksIn } from '@/lib/sources';
import { problemWords } from '@/lib/steps';
import { useFree } from '@/lib/plan';
import type { ArtifactLink, Fork, FormAnswer, Message, Outgoing } from '@/types';

const ServiceScreen = lazy(() => import('@/components/chat/service-screen'));

export const retryMenu = Menu.createHandle<{
    id: number;
    /** The model that has just failed. */
    except?: string | null;
}>();

export interface MessageViewProps {
    chatUid: string;
    onSource: (messageId: number, number: number, sentence: string) => void;
    onArtifact: (link: ArtifactLink) => void;
    message: Message;
    thinking: boolean;
    busy: boolean;
    onOpenVersion: (id: number) => void;
    /** True when the question waits for a choice and its field stays open. */
    onEdit: (id: number, text: string) => boolean;
    onRetry: (id: number) => void;
    onForm?: (question: Outgoing) => void;
    onFork?: (id: number, kind: ForkKind) => Promise<void>;
    /** The chats that were started from this message. */
    forks?: Fork[];
    /** Nothing was said after this message. */
    last?: boolean;
    sent?: FormAnswer[];
    mine?: boolean;
    reader?: boolean;
    /** One of several answers that stand side by side, with its name above it. */
    beside?: boolean;
    /** The task that made this chat. */
    task?: string | null;
}

export const MessageView = memo(function MessageView(props: MessageViewProps) {
    if (props.message.role === 'assistant') {
        return <Answer {...props} />;
    }

    return props.message.by_task ? (
        <TaskLine at={props.message.created_at} task={props.task} />
    ) : (
        <UserMessage {...props} />
    );
});

/** Stands instead of the words of the task, which are the same in every run. */
function TaskLine({ at, task }: { at: number; task?: string | null }) {
    const look = 'flex items-center gap-2 self-start text-[13px] text-muted-foreground [&>svg]:size-4';
    const when = (
        <>
            <RepeatIcon />
            <span className="inline-block first-letter:uppercase">{dayTime(at)}</span>
        </>
    );

    return task ? (
        <Link href={`/loops/${task}`} className={`${look} w-fit hover:text-foreground pointer-coarse:min-h-11`}>
            {when}
            <ChevronRightIcon />
        </Link>
    ) : (
        <p className={look}>{when}</p>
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

function UserMessage({ message, busy, onOpenVersion, onEdit, mine = true, reader }: MessageViewProps) {
    const [draft, setDraft] = useState<string>();

    if (draft !== undefined) {
        const handle = {
            submit: () => {
                if (draft.trim() && !busy) {
                    if (!onEdit(message.id, draft.trim())) {
                        setDraft(undefined);
                    }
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

    if (!mine) {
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
        last,
        onSource,
        onArtifact,
        onForm,
        onFork,
        forks,
        sent,
        reader,
        beside,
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
            <Steps steps={message.steps} growing={growing} />
            {growing && message.research?.state === 'searching' && (
                <Search research={message.research} url={reader ? undefined : `${base}/report`} />
            )}
            {message.content !== '' && (
                <Markdown
                    text={message.content}
                    growing={growing}
                    onCite={message.sources.length > 0 ? cite : undefined}
                    links={linksIn(message)}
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
            {!growing && (
                <Ending
                    message={message}
                    busy={busy}
                    reader={reader}
                    beside={beside}
                    onRetry={onRetry}
                    onForm={last ? onForm : undefined}
                />
            )}
            {!growing && !reader && message.research?.incomplete && message.research.state !== 'failed' && (
                <Button
                    variant="outline"
                    size="sm"
                    className="self-start"
                    disabled={busy}
                    onClick={() => onRetry(message.id)}
                >
                    <TelescopeIcon />
                    {t('Continue')}
                </Button>
            )}
            {!growing && (
                <div className="flex flex-wrap items-center gap-x-4">
                    {!beside && (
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
                            className="flex h-8 items-center gap-1.5 text-[13px] text-muted-foreground hover:text-foreground pointer-coarse:h-10"
                            onClick={() => onSource(message.id, message.sources[0].number, '')}
                        >
                            <GlobeIcon className="size-3.5" />
                            {tn(message.sources.length, ':count source', ':count sources')}
                        </button>
                    )}
                    <div className="ms-auto flex items-center text-muted-foreground">
                        {!beside && <Versions message={message} busy={busy} onOpen={onOpenVersion} />}
                        {message.content !== '' && <CopyButton onCopy={() => copyAnswer(message, base)} />}
                        {!beside && message.content !== '' && <ReadAloudButton url={`${base}/voice`} />}
                        {!beside && message.content !== '' && <SaveMenu base={`${base}/download`} />}
                        {!beside && onFork && <ForkMenu onFork={(kind) => onFork(message.id, kind)} />}
                        {!reader && !beside && (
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
            {!beside && forks && <Forks forks={forks} />}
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

/** How far a research is, and a way to have its report now. */
function Search({ research, url }: { research: NonNullable<Message['research']>; url?: string }) {
    const [asked, setAsked] = useState(false);
    const { part, parts } = research;

    async function write() {
        setAsked(true);
        try {
            await send('POST', url!);
        } catch (error) {
            setAsked(false);
            toast.error(reason(error));
        }
    }

    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px] text-muted-foreground">
            {parts !== null && parts > 0 && (
                <span>{t('Part :part of :parts', { part: Math.min((part ?? 0) + 1, parts), parts })}</span>
            )}
            {url && (
                <Button variant="outline" size="sm" disabled={asked} onClick={write}>
                    {t('Enough, write the report')}
                </Button>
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

type EndingProps = Pick<MessageViewProps, 'message' | 'busy' | 'reader' | 'beside' | 'onRetry' | 'onForm'>;

function Ending({ message, busy, reader, beside, onRetry, onForm }: EndingProps) {
    const alone = useFree()?.ready;
    const text = problemWords(message, alone);
    if (!text) {
        return null;
    }
    const failed = message.status === 'failed' || message.status === 'interrupted';
    const goesOn = (message.status === 'truncated' || message.status === 'stopped') && message.content !== '';

    return (
        <div
            role={failed ? 'alert' : undefined}
            className={
                failed
                    ? 'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-destructive-soft px-4 py-2.5 text-destructive'
                    : 'flex flex-wrap items-center gap-x-3 gap-y-2 text-muted-foreground'
            }
        >
            {failed && <TriangleAlertIcon className="size-4 shrink-0" />}
            <p className={failed ? 'min-w-0 flex-1' : undefined}>{text}</p>
            {goesOn && !reader && onForm && (
                <Button
                    variant="outline"
                    size="sm"
                    className="text-foreground"
                    disabled={busy}
                    onClick={() => onForm({ text: t('Continue from where you stopped.'), files: [] })}
                >
                    {t('Continue')}
                </Button>
            )}
            {failed && !reader && (
                <div className="flex flex-wrap gap-2 text-foreground">
                    <Button variant="outline" size="sm" disabled={busy} onClick={() => onRetry(message.id)}>
                        {t('Try again')}
                    </Button>
                    {!beside && !alone && (
                        <Menu.Trigger
                            handle={retryMenu}
                            payload={{ id: message.id, except: message.model_name }}
                            disabled={busy}
                            render={<Button variant="outline" size="sm" />}
                        >
                            {t('Ask another model')}
                        </Menu.Trigger>
                    )}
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
