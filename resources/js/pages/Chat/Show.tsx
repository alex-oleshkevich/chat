import { Menu } from '@base-ui/react/menu';
import { Head, Link, usePage } from '@inertiajs/react';
import { EllipsisIcon, ListIcon } from 'lucide-react';
import { memo, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';

import { Bar } from '@/components/app-layout';
import { chatMenu } from '@/components/chat/chat-menu';
import { Composer, Queue, type ComposerHandle } from '@/components/chat/composer';
import { Bubble, MessageView, retryMenu, Thinking } from '@/components/chat/message-view';
import { ModelRow } from '@/components/chat/model-picker';
import { IconButton } from '@/components/icon-button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
} from '@/components/ui/dropdown-menu';
import {
    MessageScroller,
    MessageScrollerButton,
    MessageScrollerContent,
    MessageScrollerItem,
    MessageScrollerProvider,
    MessageScrollerViewport,
    useMessageScroller,
} from '@/components/ui/message-scroller';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { patchChat } from '@/lib/chat-actions';
import { shortDate, t } from '@/lib/i18n';
import { tokensBefore } from '@/lib/price';
import { useChat } from '@/lib/use-chat';
import type { Message, MessagePage, Model } from '@/types';

const NAVIGATION_FROM = 3;

interface ShowProps {
    chat: { uid: string; title: string; folder_id: number | null; model_id: number | null };
    page: MessagePage;
    at: number | null;
    models: Model[];
}

export default function Show({ chat, page, at, models }: ShowProps) {
    const talk = useChat(chat.uid, page);
    const { path, asking, answering, ask, retry, openVersion } = talk;
    const [modelId, setModelId] = useState(chat.model_id);
    const [queue, setQueue] = useQueue(chat.uid);
    const composer = useRef<ComposerHandle>(null);

    const model = models.find((candidate) => candidate.id === modelId) ?? models[0];
    const lastStatus = path.at(-1)?.status;
    const paused = queue.length > 0 && !answering && lastStatus !== 'done';

    async function submit(text: string) {
        if (answering) {
            setQueue([...queue, text]);

            return;
        }
        if (!(await ask(text, model?.id ?? null))) {
            composer.current?.put(text);
        }
    }

    function next() {
        const [first, ...rest] = queue;
        if (first !== undefined) {
            setQueue(rest);
            void submit(first);
        }
    }

    const askNext = useEffectEvent(next);
    useEffect(() => {
        if (!answering && lastStatus === 'done') {
            askNext();
        }
    }, [answering, lastStatus]);

    async function chooseModel(id: number) {
        setModelId(id);
        localStorage.setItem('model', String(id));
        await patchChat(chat, { model_id: id });
    }

    // An answer changes the page on every frame, so everything else must get the same handlers each time.
    const handle = useStable({
        submit,
        chooseModel,
        stop: talk.stop,
        openVersion,
        retry: (id: number) => retry(id, model?.id ?? null),
        retryWith: retry,
        edit: async (id: number, text: string) => {
            if (!(await ask(text, model?.id ?? null, id))) {
                composer.current?.put(text);
            }
        },
    });
    const questions = useQuestions(path);

    const tokens = tokensBefore(path);

    return (
        <MessageScrollerProvider autoScroll defaultScrollPosition="last-anchor" scrollPreviousItemPeek={48}>
            <Head title={chat.title} />
            <ChatBar chat={chat} questions={questions} />
            <MessageScroller className="flex-1">
                <MessageScrollerViewport aria-label={t('Messages')}>
                    <MessageScrollerContent className="mx-auto w-full max-w-[720px] px-4 pt-2 pb-8 md:px-2">
                        {talk.hasMore && <Older onVisible={talk.loadOlder} />}
                        {path.map((message) => (
                            <MessageScrollerItem
                                key={message.id}
                                messageId={String(message.id)}
                                scrollAnchor={message.role === 'user'}
                            >
                                <MessageView
                                    message={message}
                                    thinking={talk.thinking === message.id}
                                    busy={answering}
                                    onOpenVersion={handle.openVersion}
                                    onEdit={handle.edit}
                                    onRetry={handle.retry}
                                />
                            </MessageScrollerItem>
                        ))}
                        {asking && (
                            <MessageScrollerItem key={asking.client_id} messageId={asking.client_id} scrollAnchor>
                                <div className="flex flex-col gap-6">
                                    <div className="flex justify-end">
                                        <Bubble text={asking.content} />
                                    </div>
                                    <Thinking />
                                </div>
                            </MessageScrollerItem>
                        )}
                    </MessageScrollerContent>
                </MessageScrollerViewport>
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-background to-transparent" />
                <MessageScrollerButton className="rounded-full shadow-lift" />
            </MessageScroller>
            <div className="mx-auto w-full max-w-[752px] px-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-4">
                <Queue
                    questions={queue}
                    paused={paused}
                    onResume={next}
                    onRemove={(index) => setQueue(queue.filter((_, position) => position !== index))}
                    onEdit={(index) => {
                        composer.current?.put(queue[index]);
                        setQueue(queue.filter((_, position) => position !== index));
                    }}
                />
                <div className="relative">
                    <Composer
                        ref={composer}
                        draftKey={chat.uid}
                        models={models}
                        modelId={model?.id ?? null}
                        onModelChange={handle.chooseModel}
                        tokensBefore={tokens}
                        onSend={handle.submit}
                        answering={answering}
                        onStop={handle.stop}
                    />
                </div>
            </div>
            <RetryMenu models={models} tokens={tokens} onPick={handle.retryWith} />
            {at !== null && <OpenAt id={at} />}
        </MessageScrollerProvider>
    );
}

type Handlers = Record<string, (...args: never[]) => unknown>;

function useStable<T extends Handlers>(handlers: T): T {
    const latest = useRef(handlers);
    useEffect(() => {
        latest.current = handlers;
    });

    return useState(
        () =>
            Object.fromEntries(
                Object.keys(handlers).map((name) => [name, (...args: never[]) => latest.current[name](...args)]),
            ) as T,
    )[0];
}

function useQuestions(path: Message[]) {
    const key = path.filter((message) => message.role === 'user').map((message) => message.id);

    // Questions never change after they are sent, so their numbers are enough to compare.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return useMemo(() => path.filter((message) => message.role === 'user'), [key.join()]);
}

function useQueue(uid: string) {
    const key = `queue:${uid}`;
    const [queue, setQueue] = useState<string[]>(() => JSON.parse(localStorage.getItem(key) ?? '[]') as string[]);

    function change(next: string[]) {
        setQueue(next);
        if (next.length > 0) {
            localStorage.setItem(key, JSON.stringify(next));
        } else {
            localStorage.removeItem(key);
        }
    }

    return [queue, change] as const;
}

const ChatBar = memo(function ChatBar({ chat, questions }: { chat: ShowProps['chat']; questions: Message[] }) {
    const { sidebar } = usePage().props;
    const listed = sidebar?.chats.find((candidate) => candidate.uid === chat.uid);
    const title = listed?.title ?? chat.title;
    const folder = sidebar?.folders.find((candidate) => candidate.id === (listed?.folder_id ?? chat.folder_id));

    return (
        <Bar>
            <h1 className="flex min-w-0 flex-1 items-center gap-2 text-[15px] tracking-tight">
                {folder && (
                    <>
                        <Link
                            href={`/?folder=${folder.id}`}
                            className="hidden max-w-48 truncate text-muted-foreground hover:text-foreground md:block"
                        >
                            {folder.name}
                        </Link>
                        <span aria-hidden className="hidden text-input md:block">
                            /
                        </span>
                    </>
                )}
                <span className="truncate font-semibold">{title}</span>
            </h1>
            {questions.length >= NAVIGATION_FROM && <Questions questions={questions} />}
            <Menu.Trigger
                handle={chatMenu}
                payload={{ uid: chat.uid, title, folder_id: folder?.id ?? null, pinned: listed?.pinned ?? false }}
                render={
                    <IconButton label={t('Chat menu')} className="pointer-coarse:size-11">
                        <EllipsisIcon />
                    </IconButton>
                }
            />
        </Bar>
    );
});

function Questions({ questions }: { questions: Message[] }) {
    const [open, setOpen] = useState(false);
    const { scrollToMessage } = useMessageScroller();

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger
                render={
                    <IconButton label={t('Questions in this chat')} className="pointer-coarse:size-11">
                        <ListIcon />
                    </IconButton>
                }
            />
            <PopoverContent
                align="end"
                className="max-h-[60dvh] w-80 max-w-[calc(100vw-24px)] gap-0 overflow-y-auto p-1"
            >
                <h2 className="px-2.5 py-1.5 text-xs text-muted-foreground">{t('Questions in this chat')}</h2>
                {questions.map((question) => (
                    <button
                        key={question.id}
                        type="button"
                        className="flex w-full items-baseline gap-3 rounded-lg px-2.5 py-1.5 text-start hover:bg-accent"
                        onClick={() => {
                            setOpen(false);
                            scrollToMessage(String(question.id), { align: 'start', behavior: 'smooth' });
                        }}
                    >
                        <span className="min-w-0 flex-1 truncate">{question.content}</span>
                        <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                            {shortDate(question.created_at)}
                        </span>
                    </button>
                ))}
            </PopoverContent>
        </Popover>
    );
}

function Older({ onVisible }: { onVisible: () => Promise<void> }) {
    const edge = useRef<HTMLDivElement>(null);
    const load = useEffectEvent(onVisible);

    useEffect(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                if (entries.some((entry) => entry.isIntersecting)) {
                    void load();
                }
            },
            { rootMargin: '600px 0px 0px' },
        );
        if (edge.current) {
            observer.observe(edge.current);
        }

        return () => observer.disconnect();
    }, []);

    return (
        <div ref={edge} className="flex h-8 items-center justify-center text-muted-foreground">
            {t('Earlier messages')}
        </div>
    );
}

function OpenAt({ id }: { id: number }) {
    const { scrollToMessage } = useMessageScroller();
    const go = useEffectEvent(() => scrollToMessage(String(id), { align: 'start', behavior: 'instant' }));

    useEffect(() => {
        const frame = requestAnimationFrame(go);

        return () => cancelAnimationFrame(frame);
    }, []);

    return null;
}

interface RetryMenuProps {
    models: Model[];
    tokens: number;
    onPick: (messageId: number, modelId: number) => void;
}

const RetryMenu = memo(function RetryMenu({ models, tokens, onPick }: RetryMenuProps) {
    return (
        <DropdownMenu handle={retryMenu}>
            {({ payload: messageId }: { payload: number | undefined }) => (
                <DropdownMenuContent align="end" className="max-h-96 w-80 max-w-[calc(100vw-24px)]">
                    <DropdownMenuGroup>
                        <DropdownMenuLabel>{t('Answer again with')}</DropdownMenuLabel>
                        {models.map((model) => (
                            <DropdownMenuItem
                                key={model.id}
                                onClick={() => messageId !== undefined && onPick(messageId, model.id)}
                            >
                                <ModelRow model={model} tokens={tokens} />
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuGroup>
                </DropdownMenuContent>
            )}
        </DropdownMenu>
    );
});
