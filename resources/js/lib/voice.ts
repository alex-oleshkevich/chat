import { send } from '@/lib/http';
import { t } from '@/lib/i18n';

const LONGEST_MS = 10 * 60_000;

export interface Recording {
    /** Ends the recording and gives its words. */
    finish: () => Promise<string>;
    drop: () => void;
}

export async function record(onLimit: () => void): Promise<Recording> {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {
        throw new Error(t('Allow the microphone for this site in the browser.'));
    });
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
    const pieces: Blob[] = [];
    recorder.ondataavailable = ({ data }) => pieces.push(data);
    const ended = new Promise((resolve) => (recorder.onstop = resolve));
    recorder.start();
    const limit = setTimeout(onLimit, LONGEST_MS);

    async function stop() {
        clearTimeout(limit);
        if (recorder.state !== 'inactive') {
            recorder.stop();
        }
        stream.getTracks().forEach((track) => track.stop());
        await ended;
    }

    return {
        drop: () => void stop(),
        async finish() {
            await stop();
            const type = recorder.mimeType.split(';')[0];
            const form = new FormData();
            form.set('audio', new File(pieces, `voice.${type.split('/')[1] ?? 'webm'}`, { type }));

            return (await send<{ text: string }>('POST', '/voice', form)).text;
        },
    };
}

interface Piece {
    sound: string;
    parts: number;
}

const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

let playing: AbortController | undefined;

/** Reads an answer aloud part by part. Only one answer sounds at a time. */
export async function readAloud(url: string, onSound: () => void): Promise<void> {
    playing?.abort();
    const { signal } = (playing = new AbortController());
    const load = (part: number) => send<Piece>('POST', url, { part }, signal);
    // Phones let only a player started by a tap make a sound, so one player starts at once and says every part.
    const player = new Audio(SILENCE);
    player.play().catch(() => undefined);

    try {
        let next: Promise<Piece> | undefined = load(0);
        for (let part = 1; next; part++) {
            const { sound, parts }: Piece = await next;
            next = part < parts ? load(part) : undefined;
            next?.catch(() => undefined);
            await play(player, sound, signal);
            onSound();
            await silence(player, signal);
        }
    } catch (error) {
        if (!signal.aborted) {
            throw error;
        }
    }
}

export function hush() {
    playing?.abort();
}

async function play(player: HTMLAudioElement, sound: string, signal: AbortSignal) {
    signal.throwIfAborted();
    player.src = sound;
    await player.play();
}

function silence(player: HTMLAudioElement, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        player.onended = () => resolve();
        player.onerror = () => reject(new Error(t('Something went wrong. Please try again.')));
        signal.addEventListener('abort', () => {
            player.pause();
            reject(new Error('stopped'));
        });
    });
}
