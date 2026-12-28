import { useEffect, useEffectEvent, useState } from 'react';

import { RefusedError, OverError, send } from '@/lib/http';
import { forgetOver, report } from '@/lib/plan';
import { newId } from '@/lib/use-chat';
import type { FileCard, Outgoing } from '@/types';

/** A question as the server keeps it. */
interface Kept extends Omit<Outgoing, 'text' | 'callsAi'> {
    client_id: string;
    content: string;
    files: FileCard[];
}

/** The questions of this person that wait for their turn. The server sends them one by one. */
export interface Line {
    questions: Kept[];
    paused: boolean;
    /** Why the last one was refused. */
    reason: string | null;
    status: number | null;
}

export interface Waiting extends Outgoing {
    id: string;
}

const EMPTY: Line = { questions: [], paused: false, reason: null, status: null };

function bodyOf({ text, callsAi, files, skill, ...rest }: Outgoing) {
    return { ...rest, content: text, files: files.map((file) => file.uid), skill: skill?.uid, calls_ai: callsAi };
}

export function useLine(uid: string, free = false) {
    const url = `/c/${uid}/queue`;
    const [line, setLine] = useState(EMPTY);
    /** On their way to the server. */
    const [added, setAdded] = useState<Waiting[]>([]);
    const { reason, status } = line;
    const over = status === 402 ? reason : null;

    const forget = useEffectEvent(() => void (free || forgetOver()));
    useEffect(() => {
        if (over !== null) {
            report(new OverError(over));

            return () => forget();
        }
    }, [over]);

    const kept = line.questions.map(({ client_id, content, ...rest }) => ({ ...rest, id: client_id, text: content }));
    const known = new Set(kept.map(({ id }) => id));
    const questions: Waiting[] = [...kept, ...added.filter(({ id }) => !known.has(id))];

    async function add(question: Outgoing, web: boolean, modelId: number | null) {
        const id = newId();
        setAdded((all) => [...all, { ...question, id }]);
        try {
            const body = { ...bodyOf(question), client_id: id, web, model_id: modelId, free };
            setLine(await send<Line>('POST', url, body));

            return true;
        } catch (error) {
            report(error);

            return false;
        } finally {
            setAdded((all) => all.filter((item) => item.id !== id));
        }
    }

    /** False when the question is not in the line any more: it has just gone to the chat. */
    async function remove(id: string) {
        try {
            await send('DELETE', `${url}/${id}`);
        } catch (error) {
            if (!(error instanceof RefusedError && error.status === 404)) {
                report(error);
            }

            return false;
        }
        setLine((now) => ({ ...now, questions: now.questions.filter((question) => question.client_id !== id) }));

        return true;
    }

    async function resume(web: boolean, modelId: number | null, agreed = free) {
        try {
            setLine(await send<Line>('PUT', url, { web, model_id: modelId, free: agreed }));
        } catch (error) {
            report(error);
        }
    }

    return {
        questions,
        paused: line.paused,
        reason: over === null ? reason : null,
        set: setLine,
        add,
        remove,
        resume,
    };
}

type Old = (Outgoing & { id?: string }) | string;

/** Questions that waited in this browser before the server kept them. They come paused, as the person has left them long ago. */
export async function moveOldLines() {
    const names = Object.keys(localStorage).filter((name) => name.startsWith('queue:'));
    if (names.length === 0) {
        return;
    }
    // Two tabs must not bring the same questions twice.
    const alone = 'locks' in navigator ? navigator.locks : undefined;
    await (alone ? alone.request('old-lines', () => moveAll(names)) : moveAll(names));
}

async function moveAll(names: string[]) {
    for (const name of names) {
        let rest = (JSON.parse(localStorage.getItem(name) ?? '[]') as Old[]).map((item) => {
            const question = typeof item === 'string' ? { text: item, files: [] } : item;

            return { ...question, id: 'id' in question && question.id ? question.id : newId() };
        });
        const save = () =>
            rest.length > 0 ? localStorage.setItem(name, JSON.stringify(rest)) : localStorage.removeItem(name);
        save();
        while (rest.length > 0 && (await move(name.slice('queue:'.length), rest[0]))) {
            rest = rest.slice(1);
            save();
        }
        if (rest.length === 0) {
            localStorage.removeItem(name);
        }
    }
}

async function move(uid: string, { id, ...question }: Waiting) {
    const url = `/c/${uid}/queue?paused=true`;
    const body = { ...bodyOf(question), client_id: id };
    try {
        await send('POST', url, body);
    } catch (error) {
        if (!(error instanceof RefusedError) || error.status !== 404) {
            return false;
        }
        // Either the chat is not here or a file is. The words are worth keeping without the file.
        const words = { client_id: id, content: question.text, calls_ai: question.callsAi };
        if (!question.text) {
            return true;
        }

        return send('POST', url, words).then(
            () => true,
            () => false,
        );
    }

    return true;
}
