import { Menu } from '@base-ui/react/menu';
import { Head, Link, router, usePage } from '@inertiajs/react';
import { EllipsisIcon, GlobeIcon, PanelLeftIcon, ShareIcon, UsersIcon } from 'lucide-react';
import { memo, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';

import { Bar } from '@/components/app-layout';
import { ArtifactView, type ArtifactHandle } from '@/components/artifact/artifact-view';
import { DraftView } from '@/components/artifact/draft';
import { Back } from '@/components/back';
import { chatMenu } from '@/components/chat/chat-menu';
import { Comparison } from '@/components/chat/comparison';
import { Contents } from '@/components/chat/contents';
import { DepthNote } from '@/components/chat/depth';
import { ResearchStart, type Asked } from '@/components/chat/research-start';
import { TemporaryActions, TemporaryNote } from '@/components/chat/temporary';
import { Composer, Queue, type ComposerHandle } from '@/components/chat/composer';
import { Bubble, QuestionFiles, Thinking } from '@/components/chat/bubble';
import { loadCards } from '@/components/cards';
import { MessageView, PointedPart, retryMenu } from '@/components/chat/message-view';
import { Answers } from '@/components/chat/drawn-form';
import { OriginLink, type Origin } from '@/components/chat/fork';
import { Faces, names } from '@/components/chat/room-panel';
import { beginTalk, isTalking, Talk } from '@/components/chat/talk';
import { ShareDialog } from '@/components/chat/share-dialog';
import { Kept, SidePanel } from '@/components/chat/side-panel';
import { SourceView } from '@/components/chat/source-view';
import { IconButton } from '@/components/icon-button';
import { PlanOver } from '@/components/plan-over';
import { Button } from '@/components/ui/button';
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
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { unlessUnsaved } from '@/components/unsaved';
import { patchChat } from '@/lib/chat-actions';
import { partsOf } from '@/lib/draft';
import { send } from '@/lib/http';
import { t } from '@/lib/i18n';
import { offered } from '@/lib/models';
import { forgetOver, report, useFree } from '@/lib/plan';
import { isInsideApp, savePage } from '@/lib/installed';
import { useLine } from '@/lib/line';
import { newId, useChat, type Company } from '@/lib/use-chat';
import { useWide } from '@/lib/use-wide';
import type { ArtifactLink, Fork, FormAnswer, Message, MessagePage, Model, Outgoing, Pointed, Wish } from '@/types';
import { cn } from 'cn';

const NAVIGATION_FROM = 3;

interface ShowProps {
    chat: {
        uid: string;
        title: string;
        folder_id: number | null;
        model_id: number | null;
        web: boolean;
        role: 'owner' | 'writer' | 'reader';
        room: boolean;
        /** Also when they are gone or the chat is a fork of theirs. */
        others_wrote: boolean;
        /** Anybody with the link sees every new message. */
        public: boolean;
        /** In no list, and goes away by itself. */
        temporary: boolean;
        me: number;
        connections: string[] | null;
        /** The models that answer together here. */
        compare: number[];
        /** The task by schedule whose result this is. */
        task: string | null;
    };
    /** Where this chat was forked from. */
    origin: Origin | null;
    forks: Fork[];
    page: MessagePage;
    at: number | null;
    share: boolean;
    models: Model[];
    answer_percent: number | null;
}

type Aside =
    | { type: 'source'; messageId: number; number: number; sentence: string }
    | { type: 'artifact'; uid: string };

export default function Show({ chat, origin, forks, page, at, share, models, answer_percent }: ShowProps) {
    const free = useFree();
    const line = useLine(chat.uid, free?.ready);
    const talk = useChat(chat.uid, page, line.set, free?.ready);
    const { path, together, asking, answering, ask, retry, openVersion } = talk;
    const [modelId, setModelId] = useState(chat.model_id);
    const [web, setWeb] = useState(chat.web);
    const [connections, setConnections] = useState(chat.connections);
    const [chosen, setCompare] = useState(chat.compare);
    const left = chosen.filter((id) => models.some((candidate) => candidate.id === id));
    const compare = left.length > 1 ? left : [];
    const [sharing, setSharing] = useState(share);
    const [goesOn] = useState(isTalking);
    const [talking, setTalking] = useState(goesOn);
    const reader = chat.role === 'reader';
    const typing = talk.company.filter((person) => person.typing && person.id !== chat.me);
    const wide = useWide();
    const params = new URLSearchParams(usePage().url.split('?')[1]);
    const asked = params.get('artifact');
    /** The artifact that takes the whole screen, with the chat to its left. */
    const studio = wide ? asked : null;
    const [aside, setAside] = useAside(chat.uid, asked);
    const [alone, setAlone] = useState(false);
    const [pointed, setPointed] = useState<Pointed>();
    const [unsaved, setUnsaved] = useState(false);
    const [starting, setStarting] = useState<Asked & { onStart: (wish: Wish) => unknown }>();
    const work = useRef<ArtifactHandle>(null);
    const composer = useRef<ComposerHandle>(null);

    const model = models.find((candidate) => candidate.id === modelId) ?? models[0];
    const last = path.at(-1);
    const summed = path.findLast((message) => message.summary)?.id;
    const lastDepth = path.findLast((message) => message.role === 'user')?.depth;

    // A new artifact opens by itself, as the person asked for it a moment ago.
    const made = path.at(-1)?.artifacts.at(-1);
    const [seen, setSeen] = useState(() => made && !isFresh(path.at(-1)) && `${made.uid}:${made.number}`);
    if (made && seen !== `${made.uid}:${made.number}`) {
        setSeen(`${made.uid}:${made.number}`);
        if (wide && !studio) {
            setAside({ type: 'artifact', uid: made.uid });
        }
    }

    const go = (query: string, how: 'push' | 'replace' = 'push') =>
        router[how]({ url: `/c/${chat.uid}${query}`, preserveState: true, preserveScroll: true });

    function enter(uid: string, editing = false) {
        setAside({ type: 'artifact', uid });
        setAlone(false);
        go(`?artifact=${uid}${editing ? '&edit=true' : ''}`);
    }

    function putBack(question: Outgoing) {
        composer.current?.put(question);
        setPointed(question.pointed);
    }

    async function say(question: Outgoing) {
        const part = pointed;
        // The model reads the saved version, so what was changed by hand goes first.
        if (work.current && !(await work.current.settle())) {
            putBack(question);

            return false;
        }
        if (part && part.name && !part.html) {
            work.current?.letGo();
        }

        return submit({ ...question, pointed: part });
    }

    async function submit(question: Outgoing) {
        // A research is agreed for the chat as it is now, so it never waits in line.
        const waits = question.depth !== 'research' && (answering || (line.questions.length > 0 && !line.paused));
        const taken = await (waits && question.callsAi !== false ? line.add : ask)(question, web, model?.id ?? null);
        if (!taken) {
            putBack(question);
        }

        return taken;
    }

    // A copy for reading offline would outlive a temporary chat.
    const kept = !chat.temporary;
    useEffect(() => (answering && kept ? savePage : undefined), [answering, kept]);
    useEffect(loadCards, []);
    // Another chat may be short enough for what is left.
    useEffect(() => () => void forgetOver(), []);

    // The Back button brings this page as it was, without the new names of its forks.
    const forked = forks.length > 0;
    useEffect(() => {
        if (forked) {
            router.reload({ only: ['forks', 'sidebar'] });
        }
    }, [forked]);

    async function chooseModel(id: number) {
        setModelId(id);
        localStorage.setItem('model', String(id));
        if (chat.role === 'owner') {
            await patchChat(chat, { model_id: id });
        }
    }

    async function chooseConnections(uids: string[]) {
        setConnections(uids);
        await patchChat(chat, { connections: uids });
    }

    /** With `goesOn` a research takes what it has found before. */
    function retryWith(id: number, author: number | null, goesOn = false) {
        const answer = path.find((message) => message.id === id);
        const question = path.find((message) => message.id === answer?.parent_id);
        if (!answer || question?.depth !== 'research') {
            return void retry(id, author);
        }
        const continues = goesOn && answer.research && answer.sources.length > 0 ? id : undefined;
        const client_id = newId();
        setStarting({
            text: question.content,
            files: question.files,
            chatUid: chat.uid,
            modelId: author,
            onStart: (research) => retry(id, author, { client_id, research, continues }),
        });
    }

    async function chooseCompare(ids: number[]) {
        setCompare(ids);
        if (chat.role === 'owner') {
            await patchChat(chat, { compare: ids });
        }
    }

    // An answer changes the page on every frame, so everything else must get the same handlers each time.
    const handle = useStable({
        submit,
        say,
        letGo: () => (work.current ? work.current.letGo() : setPointed(undefined)),
        chooseModel,
        chooseConnections,
        chooseCompare,
        share: () => setSharing(true),
        shared: () => {
            setSharing(false);
            router.reload({ only: ['chat'] });
        },
        tellTyping: () => send('POST', `/c/${chat.uid}/typing`).catch(() => undefined),
        setWeb,
        openSource: (messageId: number, number: number, sentence: string) => {
            const open = () => setAside({ type: 'source', messageId, number, sentence });
            // In the studio the source lies over the work.
            if (studio) {
                open();
            } else {
                unlessUnsaved(open);
            }
        },
        openArtifact: ({ uid }: ArtifactLink) =>
            uid !== shown && unlessUnsaved(() => (studio ? enter(uid) : setAside({ type: 'artifact', uid }))),
        stop: () => talk.stop(),
        stopOne: (id: number) => talk.stop(id),
        pick: async (answer: Message) => {
            if (await talk.pick(answer.comparison!.id, answer.id)) {
                setModelId(answer.model_id);
            }
        },
        talk: async () => setTalking(await beginTalk()),
        openVersion,
        loadUntil: talk.loadUntil,
        retry: (id: number) => retryWith(id, model?.id ?? null, true),
        retryWith,
        retrySame: (id: number) => retry(id, null),
        fork: async (id: number) => {
            // The same request goes again after a lost connection, so nothing is made twice.
            const key = `forks:${id}`;
            const clientId = sessionStorage.getItem(key) ?? newId();
            sessionStorage.setItem(key, clientId);
            const here = location.pathname;
            try {
                const { uid } = await send<{ uid: string }>('POST', `/c/${chat.uid}/messages/${id}/forks`, {
                    client_id: clientId,
                });
                sessionStorage.removeItem(key);
                if (location.pathname !== here) {
                    router.reload({ only: ['sidebar'] });
                    return;
                }
                // The Back button brings this page as it is now.
                router.appendToProp(
                    'forks',
                    { message_id: id, uid, title: chat.title },
                    { onFinish: () => router.visit(`/c/${uid}`) },
                );
            } catch (error) {
                report(error);
            }
        },
        edit: (id: number, text: string) => {
            const old = path.find((message) => message.id === id);
            const researches = old?.depth === 'research';
            const question = {
                text,
                files: old?.files ?? [],
                depth: old?.depth,
                compare: free || researches ? [] : compare,
            };
            const send = async (research?: Wish) => {
                if (!(await ask({ ...question, research }, web, model?.id ?? null, id))) {
                    composer.current?.put(question);
                }
            };
            if (researches) {
                setStarting({ ...question, chatUid: chat.uid, modelId: model?.id ?? null, onStart: send });
            } else {
                void send();
            }

            return researches;
        },
    });
    const navigable = talk.hasMore || path.filter(({ role }) => role === 'user').length >= NAVIGATION_FROM;
    const answers = useMemo(
        () => new Map(path.flatMap(({ form }) => (form ? [[form.call_id, form.answers] as const] : []))),
        [path],
    );

    const forksOf = useMemo(() => Map.groupBy(forks, (fork) => fork.message_id), [forks]);

    const { draft } = talk;
    const [unwatched, setUnwatched] = useState<string>();
    const watched = wide && !studio && draft && draft.call_id !== unwatched && partsOf(draft).kind ? draft : null;

    const close = () => {
        setAside(undefined);
        if (studio) {
            go('');
        }
    };
    const leave = () => {
        setAside({ type: 'artifact', uid: studio! });
        setAlone(false);
        // Behind a new page of the chat the next step back in the app would find the artifact again.
        go('', isInsideApp ? 'replace' : 'push');
    };
    const cited =
        aside?.type === 'source'
            ? [...path, ...[...together.values()].flat()].find((message) => message.id === aside.messageId)
            : undefined;
    const source = aside && cited && (
        <SourceView
            chatUid={chat.uid}
            message={cited}
            number={aside.type === 'source' ? aside.number : 0}
            sentence={aside.type === 'source' ? aside.sentence : ''}
            onNumber={(number) => setAside({ type: 'source', messageId: cited.id, number, sentence: '' })}
            onClose={() => setAside(undefined)}
        />
    );
    const shown = studio ?? (aside?.type === 'artifact' ? aside.uid : undefined);
    const panel = watched ? (
        <DraftView draft={watched} onClose={() => setUnwatched(watched.call_id)} />
    ) : shown ? (
        <ArtifactView
            key={shown}
            ref={work}
            uid={shown}
            newest={made?.uid === shown ? made.number : 0}
            editing={params.get('edit') === 'true'}
            busy={answering}
            beside={studio !== null}
            lead={
                studio ? (
                    <>
                        <Back unsaved={unsaved} onLeave={leave} />
                        <IconButton
                            label={alone ? t('Show the chat') : t('Hide the chat')}
                            aria-pressed={!alone}
                            onClick={() => setAlone(!alone)}
                        >
                            <PanelLeftIcon />
                        </IconButton>
                    </>
                ) : undefined
            }
            onWhole={wide && !studio ? (editing) => enter(shown, editing) : undefined}
            onClose={close}
            onAsk={reader ? undefined : (text) => handle.submit({ text, files: [] })}
            onPoint={reader ? undefined : setPointed}
            onUnsaved={setUnsaved}
        />
    ) : (
        source || null
    );

    return (
        <MessageScrollerProvider autoScroll defaultScrollPosition="last-anchor" scrollPreviousItemPeek={48}>
            <ChatTitle chat={chat} />
            <div
                className={cn(
                    'min-h-0 flex-1',
                    studio
                        ? 'fixed inset-0 z-40 grid grid-rows-[auto_minmax(0,1fr)] bg-background pt-[env(safe-area-inset-top)]'
                        : '@container flex',
                    studio && (alone ? 'grid-cols-[0_minmax(0,1fr)]' : 'grid-cols-[23rem_minmax(0,1fr)]'),
                )}
            >
                <div
                    className={cn(
                        'flex min-w-0 flex-1 flex-col',
                        studio && 'col-start-1 row-start-2 min-h-0 border-e pt-3',
                        studio && alone && 'hidden',
                    )}
                >
                    {!studio && (
                        <ChatBar
                            chat={chat}
                            origin={origin}
                            onFind={navigable ? handle.loadUntil : undefined}
                            company={talk.company}
                            onShare={handle.share}
                        />
                    )}
                    <MessageScroller className="@container/chat group/scroller flex-1">
                        <MessageScrollerViewport aria-label={t('Messages')}>
                            <MessageScrollerContent className="mx-auto w-full max-w-[752px] px-4 pt-2 pb-8 md:px-6">
                                {chat.temporary && !talk.hasMore && <TemporaryNote />}
                                {talk.hasMore && <Older onVisible={talk.loadOlder} />}
                                {path.map((message) => {
                                    const view = {
                                        chatUid: chat.uid,
                                        onSource: handle.openSource,
                                        onArtifact: handle.openArtifact,
                                        busy: answering,
                                        onOpenVersion: handle.openVersion,
                                        onEdit: handle.edit,
                                        onRetry: handle.retry,
                                        reader,
                                        onFork: chat.role === 'owner' && !chat.temporary ? handle.fork : undefined,
                                        forks: forksOf.get(message.id),
                                        keepsSummary: chat.role === 'owner' && message.id === summed,
                                    };
                                    const compared = together.get(message.id) ?? [];

                                    return (
                                        <MessageScrollerItem
                                            key={compared.length > 1 ? `c${message.comparison?.id}` : message.id}
                                            messageId={String(message.id)}
                                            scrollAnchor={message.role === 'user'}
                                        >
                                            {compared.length > 1 ? (
                                                <Comparison
                                                    {...view}
                                                    onRetry={handle.retrySame}
                                                    answers={compared}
                                                    picked={message}
                                                    thinking={talk.thinking}
                                                    last={message === last}
                                                    wanted={at}
                                                    onStop={handle.stopOne}
                                                    onPick={handle.pick}
                                                />
                                            ) : (
                                                <MessageView
                                                    {...view}
                                                    message={message}
                                                    thinking={talk.thinking.has(message.id)}
                                                    onForm={reader ? undefined : handle.submit}
                                                    last={message === last && line.questions.length === 0}
                                                    sent={answersTo(message, answers)}
                                                    task={chat.task}
                                                    mine={message.user_id === null || message.user_id === chat.me}
                                                />
                                            )}
                                        </MessageScrollerItem>
                                    );
                                })}
                                {asking && (
                                    <MessageScrollerItem
                                        key={asking.client_id}
                                        messageId={asking.client_id}
                                        scrollAnchor
                                    >
                                        <div className="flex flex-col gap-6">
                                            <div className="flex flex-col items-end gap-1">
                                                <DepthNote depth={asking.depth} />
                                                <QuestionFiles files={asking.files} />
                                                <PointedPart pointed={asking.pointed} />
                                                {asking.answers ? (
                                                    <Answers answers={asking.answers} />
                                                ) : (
                                                    asking.content && <Bubble text={asking.content} />
                                                )}
                                            </div>
                                            {asking.calls_ai && <Thinking />}
                                        </div>
                                    </MessageScrollerItem>
                                )}
                            </MessageScrollerContent>
                        </MessageScrollerViewport>
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-6 bg-linear-to-t from-background to-transparent" />
                        <MessageScrollerButton className="rounded-full shadow-lift group-has-data-speech/scroller:bottom-17! pointer-coarse:@max-lg/chat:group-has-data-speech/scroller:bottom-29!" />
                    </MessageScroller>
                    <div className="mx-auto w-full max-w-[752px] px-2 pointer-coarse:pt-px pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-4 pointer-coarse:not-has-data-picker:overflow-y-auto pointer-coarse:has-data-picker:*:not-has-data-picker:hidden">
                        <Queue
                            questions={line.questions}
                            paused={line.paused}
                            reason={line.reason}
                            onResume={() => line.resume(web, model?.id ?? null)}
                            onRemove={line.remove}
                            onEdit={async (question) => {
                                if (await line.remove(question.id)) {
                                    putBack(question);
                                }
                            }}
                        />
                        {typing.length > 0 && (
                            <p role="status" className="px-4 pb-1.5 text-[13px] text-muted-foreground">
                                {t(':names typing…', { names: names(typing) })}
                            </p>
                        )}
                        {reader ? (
                            <p className="rounded-2xl bg-muted px-4 py-3 text-center text-muted-foreground">
                                {t('You can read this chat. Ask its owner if you want to write here.')}
                            </p>
                        ) : (
                            <>
                                <PlanOver
                                    onAgree={() => line.paused && void line.resume(web, model?.id ?? null, true)}
                                />
                                <Composer
                                    ref={composer}
                                    chatUid={chat.uid}
                                    temporary={chat.temporary}
                                    draftKey={chat.temporary ? `temporary:${chat.uid}` : chat.uid}
                                    models={models}
                                    modelId={model?.id ?? null}
                                    onModelChange={handle.chooseModel}
                                    web={web}
                                    onWebChange={handle.setWeb}
                                    connections={connections}
                                    onConnectionsChange={chat.role === 'owner' ? handle.chooseConnections : undefined}
                                    depth={lastDepth === 'think' ? 'think' : undefined}
                                    compare={compare}
                                    onCompareChange={handle.chooseCompare}
                                    answerPercent={answer_percent}
                                    room={chat.room}
                                    onTyping={handle.tellTyping}
                                    onSend={handle.say}
                                    pointed={pointed}
                                    onLetGo={handle.letGo}
                                    answering={answering}
                                    onStop={handle.stop}
                                    onTalk={handle.talk}
                                />
                            </>
                        )}
                    </div>
                </div>
                {wide && (
                    <SidePanel whole={studio !== null} roomy={watched !== null || shown !== undefined}>
                        {panel}
                    </SidePanel>
                )}
            </div>
            <Sheet
                open={studio ? Boolean(source) : !wide && panel !== null}
                onOpenChange={(open) =>
                    !open && (studio ? setAside(undefined) : unlessUnsaved(() => setAside(undefined)))
                }
            >
                <SheetContent side="bottom" showCloseButton={false} className="h-[92dvh]! rounded-t-2xl bg-canvas p-0">
                    <SheetTitle className="sr-only">{t('Details')}</SheetTitle>
                    <div className="min-h-0 flex-1">
                        <Kept>{studio ? source : panel}</Kept>
                    </div>
                </SheetContent>
            </Sheet>
            {talking && (
                <Talk
                    chatUid={chat.uid}
                    answer={path.findLast((message) => message.role === 'assistant')}
                    answering={answering}
                    goesOn={goesOn}
                    onSay={(question) => ask(question, web, model?.id ?? null)}
                    onStop={handle.stop}
                    onClose={() => setTalking(false)}
                />
            )}
            <RetryMenu models={models} free={free?.ready ? free.model.name : undefined} onPick={handle.retryWith} />
            {starting && (
                <ResearchStart
                    asked={starting}
                    onStart={(wish) => {
                        setStarting(undefined);
                        void starting.onStart(wish);
                    }}
                    onClose={() => setStarting(undefined)}
                />
            )}
            {sharing && <ShareDialog uid={chat.uid} me={chat.me} onClose={handle.shared} />}
            {at !== null && (
                <OpenAt id={path.find(({ id }) => together.get(id)?.some((answer) => answer.id === at))?.id ?? at} />
            )}
        </MessageScrollerProvider>
    );
}

function answersTo(message: Message, answers: ReadonlyMap<string, FormAnswer[]>) {
    const step = message.steps.find((candidate) => answers.has(candidate.call_id));

    return step && answers.get(step.call_id);
}

const FRESH_MS = 60_000;

function isFresh(message: Message | undefined) {
    return message !== undefined && Date.now() - message.created_at < FRESH_MS;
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

/** What is open beside the chat. After a release the page loads itself again, and the panel must still be there. */
function useAside(uid: string, asked: string | null) {
    const key = `aside:${uid}`;
    const [aside, setAside] = useState<Aside | undefined>(() => {
        if (asked) {
            return { type: 'artifact', uid: asked };
        }
        const saved = sessionStorage.getItem(key);

        return saved ? (JSON.parse(saved) as Aside) : undefined;
    });
    useEffect(() => {
        if (!aside) {
            return;
        }
        sessionStorage.setItem(key, JSON.stringify(aside));

        return () => sessionStorage.removeItem(key);
    }, [key, aside]);

    return [aside, setAside] as const;
}

interface ChatBarProps {
    chat: ShowProps['chat'];
    origin: Origin | null;
    /** Loads the place that was found. Nothing while the chat is short. */
    onFind?: (id: number) => Promise<boolean>;
    company: Company[];
    onShare: () => void;
}

/** The list learns a new name first: from the first question of a fork, or from the menu. */
function useListed(chat: ShowProps['chat']) {
    const { sidebar } = usePage().props;
    const listed = sidebar?.chats.find((candidate) => candidate.uid === chat.uid);

    return { sidebar, listed, title: listed?.title ?? chat.title };
}

function ChatTitle({ chat }: { chat: ShowProps['chat'] }) {
    return <Head title={useListed(chat).title} />;
}

const ChatBar = memo(function ChatBar({ chat, origin, onFind, company, onShare }: ChatBarProps) {
    const { sidebar, listed, title } = useListed(chat);
    const folder = sidebar?.folders.find((candidate) => candidate.id === (listed?.folder_id ?? chat.folder_id));

    return (
        <Bar>
            <h1 className="flex min-w-0 flex-1 items-center gap-2 text-[15px] tracking-tight">
                {folder && (
                    <>
                        <Link
                            href={`/?folder=${folder.id}`}
                            className="hidden max-w-48 truncate text-muted-foreground hover:text-foreground md:block pointer-coarse:min-w-10 pointer-coarse:leading-11"
                        >
                            {folder.name}
                        </Link>
                        <span aria-hidden className="hidden text-input md:block">
                            /
                        </span>
                    </>
                )}
                <span className="truncate font-semibold">{title}</span>
                {origin && <OriginLink origin={origin} />}
            </h1>
            {onFind && <Contents uid={chat.uid} onFind={onFind} />}
            {chat.room && <Faces company={company} me={chat.me} onShare={onShare} />}
            {chat.public && (
                <button
                    type="button"
                    className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-[13px] text-muted-foreground hover:bg-accent pointer-coarse:h-11 pointer-coarse:px-3 compact:hidden"
                    title={t('Anybody with the link sees every new message')}
                    onClick={onShare}
                >
                    <GlobeIcon className="size-4" />
                    <span className="max-sm:sr-only">{t('Open by link')}</span>
                </button>
            )}
            {chat.temporary ? (
                <TemporaryActions uid={chat.uid} />
            ) : (
                <>
                    <Button variant="outline" size="sm" className="pointer-coarse:h-11" onClick={onShare}>
                        {chat.room ? <UsersIcon /> : <ShareIcon />}
                        <span className="max-sm:sr-only compact:sr-only">{chat.room ? t('People') : t('Share')}</span>
                        {chat.public && (
                            <span className="hidden compact:inline">
                                <GlobeIcon />
                                <span className="sr-only">{t('Open by link')}</span>
                            </span>
                        )}
                    </Button>
                    <Menu.Trigger
                        handle={chatMenu}
                        payload={{
                            uid: chat.uid,
                            title,
                            folder_id: folder?.id ?? null,
                            pinned: listed?.pinned ?? false,
                            mine: chat.role === 'owner',
                            origin: origin ?? undefined,
                        }}
                        render={
                            <IconButton label={t('Chat menu')} className="pointer-coarse:size-11">
                                <EllipsisIcon />
                            </IconButton>
                        }
                    />
                </>
            )}
        </Bar>
    );
});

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
    /** The only one that answers while the plan is used up. */
    free?: string;
    onPick: (messageId: number, modelId: number | null) => void;
}

const RetryMenu = memo(function RetryMenu({ models, free, onPick }: RetryMenuProps) {
    return (
        <DropdownMenu handle={retryMenu}>
            {({ payload }) => (
                <DropdownMenuContent
                    align="end"
                    className="max-h-[min(24rem,var(--available-height))] w-72 max-w-[calc(100vw-24px)]"
                >
                    <DropdownMenuGroup>
                        <DropdownMenuLabel>{t('Answer again with')}</DropdownMenuLabel>
                        {(free === undefined ? offered(models, payload?.except) : [{ id: null, name: free }]).map(
                            (model) => (
                                <DropdownMenuItem
                                    key={model.id}
                                    onClick={() => payload && onPick(payload.id, model.id)}
                                >
                                    <span className="truncate">{model.name}</span>
                                </DropdownMenuItem>
                            ),
                        )}
                    </DropdownMenuGroup>
                </DropdownMenuContent>
            )}
        </DropdownMenu>
    );
});
