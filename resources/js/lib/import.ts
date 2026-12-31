import { RefusedError, send } from '@/lib/http';

interface OldMessage {
    asked: boolean;
    text: string;
    at: number;
}

export interface OldChat {
    id: string;
    title: string;
    messages: OldMessage[];
}

export interface Found {
    from: 'ChatGPT' | 'Claude';
    chats: OldChat[];
}

interface GptNode {
    parent: string | null;
    message: {
        author: { role: string };
        create_time: number | null;
        content: { content_type: string; parts?: unknown[] };
        metadata?: { is_visually_hidden_from_conversation?: boolean };
    } | null;
}

interface GptChat {
    id?: string;
    conversation_id?: string;
    title: string | null;
    create_time: number;
    current_node: string;
    mapping: Record<string, GptNode>;
}

interface ClaudeChat {
    uuid: string;
    name: string;
    chat_messages: {
        sender: string;
        text: string;
        content?: { type: string; text?: string }[];
        created_at: string;
    }[];
}

const MOST_CHATS = 100;
const MOST_LETTERS = 2_000_000;
const LONGEST_TEXT = 400_000;
const MOST_MESSAGES = 5000;

/** The server takes a number of portions a minute, so a long history waits for the next minute. */
const PAUSE_MS = 10_000;
const MOST_PAUSES = 12;

const END_OF_ZIP = 0x06054b50;
const ZIP_ENTRY = 0x02014b50;
const END_LENGTH = 22;
const LONGEST_NOTE = 65_535;

async function inflate(bytes: Blob) {
    return new Response(bytes.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

/**
 * Takes the texts out of an archive by its list of contents, so gigabytes of pictures beside them are never read.
 * An archive over 4 GB has another list and is not understood.
 */
async function unzip(file: File, wanted: RegExp) {
    const from = Math.max(0, file.size - END_LENGTH - LONGEST_NOTE);
    const tail = new DataView(await file.slice(from).arrayBuffer());
    let end = tail.byteLength - END_LENGTH;
    while (end >= 0 && tail.getUint32(end, true) !== END_OF_ZIP) {
        end--;
    }
    if (end < 0) {
        return [];
    }
    const start = tail.getUint32(end + 16, true);
    const list = new DataView(await file.slice(start, start + tail.getUint32(end + 12, true)).arrayBuffer());

    const texts: string[] = [];
    for (let at = 0; at + 46 <= list.byteLength && list.getUint32(at, true) === ZIP_ENTRY;) {
        const [nameLength, extraLength, noteLength] = [28, 30, 32].map((field) => list.getUint16(at + field, true));
        const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameLength));
        if (wanted.test(name)) {
            const packed = list.getUint16(at + 10, true) !== 0;
            const size = list.getUint32(at + 20, true);
            const place = list.getUint32(at + 42, true);
            const head = new DataView(await file.slice(place, place + 30).arrayBuffer());
            const body = place + 30 + head.getUint16(26, true) + head.getUint16(28, true);
            const bytes = file.slice(body, body + size);
            texts.push(await (packed ? inflate(bytes) : bytes.text()));
        }
        at += 46 + nameLength + extraLength + noteLength;
    }

    return texts;
}

function fromGpt(chat: GptChat): OldChat {
    const messages: OldMessage[] = [];
    for (let id: string | null = chat.current_node; id; id = chat.mapping[id]?.parent ?? null) {
        const message = chat.mapping[id]?.message;
        if (!message || message.metadata?.is_visually_hidden_from_conversation) {
            continue;
        }
        const { role } = message.author;
        const spoken = /^(multimodal_)?text$/.test(message.content.content_type);
        if (spoken && (role === 'user' || role === 'assistant')) {
            const text = (message.content.parts ?? []).filter((part) => typeof part === 'string').join('\n');
            messages.push({ asked: role === 'user', text, at: (message.create_time ?? chat.create_time) * 1000 });
        }
    }

    return { id: chat.conversation_id ?? chat.id ?? '', title: chat.title ?? '', messages: messages.reverse() };
}

function fromClaude(chat: ClaudeChat): OldChat {
    return {
        id: chat.uuid,
        title: chat.name,
        messages: chat.chat_messages.map((message) => ({
            asked: message.sender === 'human',
            text: message.text || (message.content ?? []).map((part) => part.text ?? '').join('\n'),
            at: Date.parse(message.created_at),
        })),
    };
}

function tidy(chat: OldChat): OldChat {
    return {
        id: chat.id,
        title: chat.title.slice(0, 300),
        messages: chat.messages
            .filter(({ text }) => text.trim() !== '')
            .slice(-MOST_MESSAGES)
            .map(({ asked, text, at }) => ({
                asked,
                text: text.slice(0, LONGEST_TEXT),
                at: Number.isFinite(at) ? Math.round(at) : 0,
            })),
    };
}

/** Reads what ChatGPT or Claude gives when a person asks for their data. */
export async function read(file: File): Promise<Found | null> {
    try {
        const texts = /\.json$/i.test(file.name)
            ? [await file.text()]
            : await unzip(file, /(^|\/)conversations[^/]*\.json$/);
        const all = texts.flatMap((text) => JSON.parse(text) as (GptChat | ClaudeChat)[]);
        const first = all[0];
        if (!first || !('mapping' in first || 'chat_messages' in first)) {
            return null;
        }
        const chats = all
            .map((chat) => tidy('mapping' in chat ? fromGpt(chat) : fromClaude(chat)))
            .filter(({ id, messages }) => id && messages.length > 0);

        return { from: 'mapping' in first ? 'ChatGPT' : 'Claude', chats };
    } catch {
        return null;
    }
}

async function portion(found: Found) {
    for (let pauses = 0; ; pauses++) {
        try {
            return await send<{ added: number }>('POST', '/import', found);
        } catch (error) {
            if (!(error instanceof RefusedError && error.status === 429 && pauses < MOST_PAUSES)) {
                throw error;
            }
            await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
        }
    }
}

/** Sends the chats in portions and tells how many are done. Gives the number of new ones. */
export async function bring({ from, chats }: Found, onProgress: (done: number) => void) {
    let added = 0;
    for (let start = 0; start < chats.length;) {
        let [end, letters] = [start, 0];
        do {
            letters += chats[end].messages.reduce((sum, { text }) => sum + text.length, 0);
            end++;
        } while (end < chats.length && end - start < MOST_CHATS && letters < MOST_LETTERS);
        const result = await portion({ from, chats: chats.slice(start, end) });
        added += result.added;
        onProgress(end);
        start = end;
    }

    return added;
}
