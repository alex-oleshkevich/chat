import { router } from '@inertiajs/react';
import { useEffect, useEffectEvent, useMemo, useReducer, useRef, useState } from 'react';

import { branch, compared, open, reduce, type Numbered, type ServerEvent } from '@/lib/chat';
import { send, sendQuestion } from '@/lib/http';
import { forgetOver, report } from '@/lib/plan';
import type { Line } from '@/lib/line';
import type { MessagePage, Outgoing, Wish } from '@/types';

const HIDDEN_TAB_DELAY = 250;
const RECONNECT_DELAY = 3000;

export interface Company {
    id: number;
    name: string;
    typing: boolean;
}

export function newId() {
    return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, '0')).join(
        '',
    );
}

/** How another research on the same question begins. */
interface Terms {
    client_id: string;
    research: Wish;
    /** The report whose material is used. */
    continues?: number;
}

let lost: { id: string; question: string } | undefined;

const nameOf = ({ text, files, pointed }: Outgoing) => [text, ...files.map(({ uid }) => uid), pointed?.place].join();

/** The same question sent again after a failure keeps its id, because the server may have it already. */
export function questionId(question: Outgoing) {
    return question.id ?? (lost?.question === nameOf(question) ? lost.id : newId());
}

export function questionEnded(id: string, question: Outgoing, taken: boolean) {
    lost = taken ? undefined : { id, question: nameOf(question) };
}

export function useChat(uid: string, page: MessagePage, onLine: (line: Line) => void, free = false) {
    const [state, dispatch] = useReducer(reduce, page, open);
    const [company, setCompany] = useState<Company[]>([]);
    const path = useMemo(() => branch(state), [state]);
    const together = useMemo(() => compared(state, path), [state, path]);
    const base = `/c/${uid}`;
    const { lost } = state;
    const loadingOlder = useRef(false);
    const starting = useRef<Promise<unknown>>(undefined);
    const cursor = useEffectEvent(() => state.cursor);
    const showLine = useEffectEvent(onLine);
    const [tab] = useState(newId);

    useEffect(() => {
        if (!lost) {
            return;
        }
        let timer = 0;
        const abort = new AbortController();
        const read = () => {
            send<MessagePage>('GET', `${base}/messages`, undefined, abort.signal)
                .then((fresh) => dispatch({ type: 'page', page: fresh, at_head: true }))
                .catch(() => {
                    if (!abort.signal.aborted) {
                        timer = window.setTimeout(read, RECONNECT_DELAY);
                    }
                });
        };
        read();

        return () => {
            abort.abort();
            clearTimeout(timer);
        };
    }, [base, lost]);

    useEffect(() => {
        if (lost) {
            return;
        }
        let source: EventSource;
        let last = cursor();
        let reconnect = 0;
        let waiting: Numbered[] = [];
        let frame = 0;
        let timer = 0;

        const flush = () => {
            cancelAnimationFrame(frame);
            clearTimeout(timer);
            frame = timer = 0;
            const events = waiting;
            waiting = [];
            if (events.length > 0) {
                dispatch({ type: 'events', events });
            }
            const changesList = (event: ServerEvent) =>
                event.type === 'title' || (event.type === 'message' && event.message.role === 'assistant');
            if (events.some(changesList)) {
                router.reload({ only: ['sidebar', 'plan'] });
            }
        };
        const receive = (seq: string, event: ServerEvent) => {
            last = Number(seq);
            waiting.push({ ...event, seq: last });
            // Hidden tabs get no animation frames, so a timer keeps the chat moving there.
            if (document.hidden) {
                timer ||= window.setTimeout(flush, HIDDEN_TAB_DELAY);
            } else {
                frame ||= requestAnimationFrame(flush);
            }
        };

        // The server calls the person back to a long answer only when the chat is not on their screen.
        const tellAttention = () =>
            void send('PUT', `${base}/attention`, { tab, away: document.hidden }, undefined, true).catch(
                () => undefined,
            );

        const connect = () => {
            source = new EventSource(`${base}/events?after=${last}&tab=${tab}`);
            source.addEventListener('open', () => document.hidden && tellAttention());
            source.addEventListener('queue', (event: MessageEvent<string>) => showLine(JSON.parse(event.data) as Line));
            source.addEventListener('chat', (event: MessageEvent<string>) =>
                receive(event.lastEventId, JSON.parse(event.data) as ServerEvent),
            );
            source.addEventListener('reset', () => dispatch({ type: 'lost' }));
            source.addEventListener('people', (event: MessageEvent<string>) =>
                setCompany(JSON.parse(event.data) as Company[]),
            );
            source.addEventListener('gone', () => router.visit('/'));
            // The browser retries a dropped connection itself, but gives up on an error status.
            source.addEventListener('error', () => {
                if (source.readyState === EventSource.CLOSED) {
                    reconnect = window.setTimeout(connect, RECONNECT_DELAY);
                }
            });
        };

        connect();
        document.addEventListener('visibilitychange', flush);
        document.addEventListener('visibilitychange', tellAttention);

        return () => {
            source.close();
            clearTimeout(reconnect);
            cancelAnimationFrame(frame);
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', flush);
            document.removeEventListener('visibilitychange', tellAttention);
        };
    }, [base, lost, tab]);

    async function attempt(work: Promise<unknown>) {
        try {
            await work;
            if (!free) {
                forgetOver();
            }

            return true;
        } catch (error) {
            report(error);

            return false;
        }
    }

    function start(work: Promise<unknown>) {
        const started = attempt(work);
        starting.current = started;

        return started;
    }

    /** Without a number all the answers stop. */
    async function stop(id?: number) {
        // The server has nothing to stop until the question reaches it.
        await starting.current;

        return attempt(send('DELETE', `${base}/answer${id === undefined ? '' : `?id=${id}`}`));
    }

    async function ask(outgoing: Outgoing, web: boolean, modelId: number | null, replaces?: number) {
        const {
            text: content,
            files,
            skill,
            form,
            pointed,
            callsAi = true,
            aloud,
            depth,
            research,
            compare,
        } = outgoing;
        const parentId = replaces === undefined ? state.head : (state.known.get(replaces)?.parent_id ?? null);
        const uids = files.map((file) => file.uid);
        const question = {
            client_id: questionId(outgoing),
            content,
            files,
            parent_id: parentId,
            answers: form?.answers,
            pointed,
            depth,
            calls_ai: callsAi,
        };
        dispatch({ type: 'asked', question });

        const { client_id } = question;
        const accepted = await start(
            sendQuestion(`${base}/messages`, {
                free,
                client_id,
                content,
                files: uids,
                skill: skill?.uid,
                web,
                model_id: modelId,
                replaces,
                form,
                pointed,
                aloud,
                depth,
                research,
                compare,
                calls_ai: callsAi,
            }),
        );
        questionEnded(client_id, outgoing, accepted);
        if (!accepted) {
            dispatch({ type: 'refused' });
        }

        return accepted;
    }

    async function loadOlder() {
        const oldest = path[0];
        if (!oldest?.parent_id || loadingOlder.current) {
            return;
        }
        loadingOlder.current = true;
        await attempt(
            send<MessagePage>('GET', `${base}/messages?before=${oldest.id}`).then((older) =>
                dispatch({ type: 'page', page: older, at_head: false }),
            ),
        );
        loadingOlder.current = false;
    }

    /** Loads everything back to this message, so that the page can go to it. */
    async function loadUntil(id: number) {
        const oldest = path[0];
        if (!oldest || path.some((message) => message.id === id)) {
            return true;
        }

        return attempt(
            send<MessagePage>('GET', `${base}/messages?before=${oldest.id}&until=${id}`).then((older) =>
                dispatch({ type: 'page', page: older, at_head: false }),
            ),
        );
    }

    return {
        path,
        /** The answers of every comparison in the branch. */
        together,
        company,
        asking: state.asking,
        thinking: state.thinking,
        draft: state.draft,
        answering:
            state.asking?.calls_ai === true ||
            [...path, ...[...together.values()].flat()].some((message) => message.status === 'streaming'),
        hasMore: path[0] !== undefined && path[0].parent_id !== null,
        ask,
        loadOlder,
        loadUntil,
        retry: (id: number, modelId: number | null, terms?: Terms) =>
            start(send('POST', `${base}/messages/${id}/answers`, { model_id: modelId, free, ...terms })),
        pick: (comparisonId: number, answerId: number) =>
            attempt(send('PUT', `${base}/comparisons/${comparisonId}`, { answer_id: answerId })),
        openVersion: (id: number) => attempt(send('PUT', `${base}/messages/${id}/open`)),
        stop,
    };
}
