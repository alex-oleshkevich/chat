import { getClerkInstance } from '@clerk/expo';
import { useQueryClient } from '@tanstack/react-query';
import { fetch } from 'expo/fetch';
import { randomUUID } from 'expo-crypto';
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { attempt } from '@/components/toast';
import { API, bearer, GoneError, send } from '@/lib/api';
import { branch, open, reduce, type Numbered, type ServerEvent } from '@/lib/chat';
import type { Line } from '@/lib/line';
import { EventReader } from '@/lib/sse';
import type { MessagePage, Outgoing } from '@/types';

const RECONNECT_MS = 2500;
/** Words are shown a few times a second, so a long answer does not keep the phone busy. */
const FLUSH_MS = 70;

let unsure: { id: string; content: string } | undefined;

/** The same question sent again after a lost connection keeps its number, and the server does not ask twice. */
export function questionId(content: string) {
    if (unsure?.content !== content) {
        unsure = { id: randomUUID(), content };
    }

    return unsure.id;
}

export function questionArrived() {
    unsure = undefined;
}

const pause = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
    });

interface Listener {
    onEvent: (event: Numbered) => void;
    onLine: (line: Line) => void;
    onReset: () => void;
    onGone: () => void;
}

async function listen(base: string, from: number, signal: AbortSignal, { onEvent, onLine, onReset, onGone }: Listener) {
    let last = from;
    while (!signal.aborted) {
        const since = Date.now();
        try {
            const response = await fetch(`${API}${base}/events?after=${last}`, {
                signal,
                headers: { ...(await bearer()), Accept: 'text/event-stream' },
            });
            if (response.status === 401) {
                return void getClerkInstance().signOut();
            }
            if (response.status === 403 || response.status === 404) {
                return onGone();
            }
            if (response.ok && response.body) {
                const reader = response.body.getReader();
                const [events, text] = [new EventReader(), new TextDecoder()];
                for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
                    for (const { event, data, id } of events.read(text.decode(piece.value, { stream: true }))) {
                        if (event === 'chat') {
                            last = Number(id);
                            onEvent({ ...(JSON.parse(data) as ServerEvent), seq: last });
                        } else if (event === 'queue') {
                            onLine(JSON.parse(data) as Line);
                        } else if (event === 'reset') {
                            return onReset();
                        } else if (event === 'gone') {
                            return onGone();
                        }
                    }
                }
                // The server closes every stream after five minutes, and the next one begins at once.
                if (Date.now() - since > RECONNECT_MS) {
                    continue;
                }
            }
        } catch {
            // The network is away or the app was put aside.
        }
        await pause(RECONNECT_MS, signal);
    }
}

type Attempt = (work: Promise<unknown>) => Promise<boolean>;

interface Watcher {
    onLine: (line: Line) => void;
    onGone: () => void;
}

export function useChat(uid: string, page: MessagePage, attemptAsk: Attempt, { onLine, onGone }: Watcher) {
    const queries = useQueryClient();
    const [state, dispatch] = useReducer(reduce, page, open);
    const [awake, setAwake] = useState(AppState.currentState !== 'background');
    const path = useMemo(() => branch(state), [state]);
    const base = `/chats/${uid}`;
    const { lost, cursor } = state;
    const latest = useRef({ cursor, onLine, onGone });
    const loadingOlder = useRef(false);
    const starting = useRef<Promise<unknown>>(undefined);

    useEffect(() => {
        latest.current = { cursor, onLine, onGone };
    });

    useEffect(() => {
        const watching = AppState.addEventListener('change', (next) => setAwake(next !== 'background'));

        return () => watching.remove();
    }, []);

    useEffect(() => {
        if (!lost || !awake) {
            return;
        }
        const abort = new AbortController();
        void (async () => {
            while (!abort.signal.aborted) {
                try {
                    const fresh = await send<MessagePage>('GET', `${base}/messages`, undefined, abort.signal);

                    return dispatch({ type: 'page', page: fresh, at_head: true });
                } catch (error) {
                    if (error instanceof GoneError) {
                        return latest.current.onGone();
                    }
                    await pause(RECONNECT_MS, abort.signal);
                }
            }
        })();

        return () => abort.abort();
    }, [base, lost, awake]);

    useEffect(() => {
        if (lost || !awake) {
            return;
        }
        const abort = new AbortController();
        let waiting: Numbered[] = [];
        let timer: ReturnType<typeof setTimeout> | undefined;
        const flush = () => {
            timer = undefined;
            const events = waiting;
            waiting = [];
            dispatch({ type: 'events', events });
            if (events.some(({ type }) => type === 'title' || type === 'message')) {
                void queries.invalidateQueries({ queryKey: ['chats'] });
            }
        };
        void listen(base, latest.current.cursor, abort.signal, {
            onEvent: (event) => {
                waiting.push(event);
                timer ??= setTimeout(flush, FLUSH_MS);
            },
            onLine: (line) => latest.current.onLine(line),
            onReset: () => dispatch({ type: 'lost' }),
            onGone: () => latest.current.onGone(),
        });

        return () => {
            abort.abort();
            clearTimeout(timer);
        };
    }, [base, lost, awake, queries]);

    function start(work: Promise<unknown>) {
        const started = attemptAsk(work);
        starting.current = started;

        return started;
    }

    async function ask(
        { text: content, files, form, aloud, depth }: Outgoing,
        web: boolean,
        modelId: number | null,
        replaces?: number,
    ) {
        const uids = files.map((file) => file.uid);
        const question = {
            client_id: questionId([content, ...uids].join()),
            content,
            files,
            parent_id: replaces === undefined ? state.head : (state.known.get(replaces)?.parent_id ?? null),
            answers: form?.answers,
            depth,
            calls_ai: true,
        };
        dispatch({ type: 'asked', question });
        const accepted = await start(
            send('POST', `${base}/messages`, {
                client_id: question.client_id,
                content,
                files: uids,
                web,
                model_id: modelId,
                replaces,
                form,
                aloud,
                depth,
            }),
        );
        if (accepted) {
            questionArrived();
        } else {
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

    /** Loads everything back to this message, so that the list can go to it. */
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
        asking: state.asking,
        thinking: state.thinking,
        answering: state.asking?.calls_ai === true || path.some((message) => message.status === 'streaming'),
        ask,
        loadOlder,
        loadUntil,
        retry: (id: number, modelId: number | null) =>
            start(send('POST', `${base}/messages/${id}/answers`, { model_id: modelId })),
        openVersion: (id: number) => attempt(send('PUT', `${base}/messages/${id}/open`)),
        stop: async () => {
            // The server has nothing to stop until the question reaches it.
            await starting.current;

            return attempt(send('DELETE', `${base}/answer`));
        },
    };
}
