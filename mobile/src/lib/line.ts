import { useState } from 'react';

import { GoneError, send } from '@/lib/api';
import { questionArrived, questionId } from '@/lib/use-chat';
import type { FileCard, Outgoing } from '@/types';

/** The questions of this person that wait for their turn. The server sends them one by one. */
export interface Line {
    questions: (Omit<Outgoing, 'text'> & { client_id: string; content: string; files: FileCard[] })[];
    paused: boolean;
    /** Why the last one was refused. */
    reason: string | null;
    status: number | null;
}

export interface Queued extends Outgoing {
    id: string;
}

export function useLine(uid: string, attempt: (work: Promise<unknown>) => Promise<boolean>) {
    const base = `/chats/${uid}/queue`;
    const [line, setLine] = useState<Line>({ questions: [], paused: false, reason: null, status: null });
    const usedUp = line.status === 402;

    return {
        questions: line.questions.map(({ client_id, content, ...rest }): Queued => ({
            ...rest,
            id: client_id,
            text: content,
        })),
        paused: line.paused,
        reason: usedUp ? null : line.reason,
        /** The plan is used up, in the words of the server. */
        over: usedUp ? (line.reason ?? undefined) : undefined,
        set: setLine,
        add: async ({ text: content, files, depth }: Outgoing, web: boolean, modelId: number | null) => {
            const uids = files.map((file) => file.uid);
            const question = { content, files: uids, depth, web, model_id: modelId, calls_ai: true };
            const client_id = questionId([content, ...uids].join());
            const added = await attempt(send<Line>('POST', base, { ...question, client_id }).then(setLine));
            if (added) {
                questionArrived();
            }

            return added;
        },
        /** False when the question has just gone to the chat, so there is nothing to take out. */
        remove: async (id: string) => {
            let there = true;
            const removed = await attempt(
                send('DELETE', `${base}/${id}`).catch((error: unknown) => {
                    if (!(error instanceof GoneError)) {
                        throw error;
                    }
                    there = false;
                }),
            );
            if (removed && there) {
                setLine((now) => ({ ...now, questions: now.questions.filter(({ client_id }) => client_id !== id) }));
            }

            return removed && there;
        },
        resume: (web: boolean, modelId: number | null) =>
            attempt(send<Line>('PUT', base, { web, model_id: modelId }).then(setLine)),
    };
}
