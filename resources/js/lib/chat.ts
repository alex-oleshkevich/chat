import { partsOf, type Draft } from '@/lib/draft';
import type { Depth, FileCard, FormAnswer, Message, MessagePage, Pointed, Step } from '@/types';

export interface Question {
    client_id: string;
    content: string;
    files: FileCard[];
    parent_id: number | null;
    answers?: FormAnswer[];
    pointed?: Pointed;
    depth?: Depth;
    calls_ai: boolean;
}

export interface ChatState {
    known: ReadonlyMap<number, Message>;
    head: number | null;
    asking: Question | null;
    thinking: ReadonlySet<number>;
    draft: Draft | null;
    /** The number of the last event already applied. */
    cursor: number;
    /** The events no longer add up to the chat, so the page must be read again. */
    lost: boolean;
}

export type ServerEvent =
    | { type: 'message'; message: Message }
    | { type: 'delta'; id: number; text: string }
    | { type: 'thinking'; id: number }
    | ({ type: 'draft' } & Draft)
    | { type: 'step'; id: number; step: Step }
    | { type: 'head'; id: number }
    | { type: 'title'; title: string };

export type Numbered = ServerEvent & { seq: number };

export type Action =
    | { type: 'events'; events: Numbered[] }
    | { type: 'page'; page: MessagePage; at_head: boolean }
    | { type: 'asked'; question: Question }
    | { type: 'refused' }
    | { type: 'lost' };

export function open(page: MessagePage): ChatState {
    const last = page.messages.at(-1);

    return {
        known: new Map([...page.beside, ...page.messages].map((message) => [message.id, message])),
        head: last?.id ?? null,
        asking: null,
        thinking: new Set(),
        draft: null,
        cursor: page.cursor,
        lost: false,
    };
}

export function reduce(state: ChatState, action: Action): ChatState {
    switch (action.type) {
        case 'asked':
            // The reply to the first try can be lost after the answer has come.
            return arrived(state, action.question) ? state : { ...state, asking: action.question };
        case 'refused':
            return { ...state, asking: null };
        case 'lost':
            return { ...state, lost: true };
        case 'page': {
            const known = new Map(state.known);
            for (const message of [...action.page.beside, ...action.page.messages]) {
                known.set(message.id, message);
            }
            if (!action.at_head) {
                return { ...state, known };
            }
            const head = action.page.messages.at(-1)?.id ?? null;

            return {
                ...state,
                known,
                head,
                asking: answers(known, head, state.asking) ? null : state.asking,
                cursor: action.page.cursor,
                lost: false,
            };
        }
        case 'events':
            return applyAll(state, action.events);
    }
}

function applyAll(state: ChatState, events: Numbered[]): ChatState {
    const known = new Map(state.known);
    const thinking = new Set(state.thinking);
    let { head, asking, draft, cursor, lost } = state;

    for (const event of events) {
        if (event.seq <= cursor) {
            continue;
        }
        cursor = event.seq;
        switch (event.type) {
            case 'message': {
                const { message } = event;
                known.set(message.id, message);
                const hidden = message.comparison && message.comparison.picked_id !== message.id;
                for (const id of hidden ? [] : message.versions) {
                    const version = known.get(id);
                    if (version && version.versions.join() !== message.versions.join()) {
                        known.set(id, { ...version, versions: message.versions });
                    }
                }
                thinking.delete(message.id);
                if (draft?.id === message.id && !isMaking(message, draft)) {
                    draft = null;
                }
                break;
            }
            case 'delta': {
                const message = known.get(event.id);
                if (message) {
                    known.set(event.id, { ...message, content: message.content + event.text });
                }
                thinking.delete(event.id);
                break;
            }
            case 'step': {
                const message = known.get(event.id);
                if (message) {
                    const rest = message.steps.filter((step) => step.call_id !== event.step.call_id);
                    const steps = [...rest, event.step].sort((one, other) => one.seq - other.seq);
                    known.set(event.id, { ...message, steps });
                }
                thinking.delete(event.id);
                break;
            }
            case 'thinking':
                thinking.add(event.id);
                break;
            case 'draft':
                draft = {
                    id: event.id,
                    call_id: event.call_id,
                    text: (draft?.call_id === event.call_id ? draft.text : '') + event.text,
                };
                break;
            case 'head':
                lost ||= !known.has(event.id);
                head = event.id;
                if (answers(known, head, asking)) {
                    asking = null;
                }
                break;
        }
    }

    const message = draft && known.get(draft.id);
    if (draft && message && message.steps.some((step) => step.call_id === draft.call_id && !step.title)) {
        const { title } = partsOf(draft);
        const steps = message.steps.map((step) => (step.call_id === draft.call_id ? { ...step, title } : step));
        known.set(message.id, { ...message, steps });
    }

    return { known, head, asking, thinking, draft, cursor, lost };
}

function isMaking(message: Message, draft: Draft) {
    return message.steps.some((step) => step.call_id === draft.call_id && step.status === 'running');
}

function answers(messages: ReadonlyMap<number, Message>, head: number | null, asking: Question | null) {
    const newest = head === null ? undefined : messages.get(head);
    const question = newest?.role === 'assistant' ? messages.get(newest.parent_id ?? 0) : newest;

    return asking !== null && question?.client_id === asking.client_id;
}

function arrived(state: ChatState, question: Question) {
    // Phones have no helpers on iterators.
    return [...state.known.values()].some((message) => message.client_id === question.client_id);
}

/** The visible branch: from the newest message up through its parents. */
export function branch(state: ChatState): Message[] {
    const tip = state.asking ? state.asking.parent_id : state.head;
    const path: Message[] = [];

    for (let message = known(state, tip); message; message = known(state, message.parent_id)) {
        path.push(message);
    }

    return path.reverse();
}

/** The answers given together with those of the branch, by the number of the one that stands in it. */
export function compared(state: ChatState, path: Message[]): ReadonlyMap<number, Message[]> {
    const shown = path.filter((message) => message.comparison);
    if (shown.length === 0) {
        return NONE;
    }

    return new Map(
        shown.map((message) => {
            // An answer asked for again stands in the place of the old one.
            const places = new Map<number, Message>();
            for (const other of state.known.values()) {
                if (other.comparison?.id === message.comparison?.id) {
                    const { place } = other.comparison!;
                    const older = places.get(place);
                    places.set(place, older && older.id > other.id ? older : other);
                }
            }

            return [message.id, [...places].sort(([one], [other]) => one - other).map(([, answer]) => answer)];
        }),
    );
}

const NONE: ReadonlyMap<number, Message[]> = new Map();

function known(state: ChatState, id: number | null) {
    return id === null ? undefined : state.known.get(id);
}
