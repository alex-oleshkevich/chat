import { send } from '@/lib/http';
import { t } from '@/lib/i18n';

const LONGEST_MS = 10 * 60_000;
/** How much of a recording a closed page may lose. */
const PIECE_MS = 10_000;

export interface Recording {
    finish: () => Promise<File>;
    drop: () => void;
}

function microphone() {
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

    return navigator.mediaDevices.getUserMedia({ audio }).catch(() => {
        throw new Error(t('Allow the microphone for this site in the browser.'));
    });
}

export async function record(onLimit: () => void, onPiece: (soFar: File) => void): Promise<Recording> {
    const stream = await microphone();
    const recording = capture(stream, onPiece);
    const limit = setTimeout(onLimit, LONGEST_MS);
    const release = () => {
        clearTimeout(limit);
        stream.getTracks().forEach((track) => track.stop());
    };

    return {
        drop: () => {
            recording.drop();
            release();
        },
        finish: () => recording.finish().finally(release),
    };
}

function capture(stream: MediaStream, onPiece?: (soFar: File) => void): Recording {
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
    const pieces: Blob[] = [];
    recorder.ondataavailable = ({ data }) => {
        pieces.push(data);
        if (recorder.state !== 'inactive') {
            onPiece?.(whole());
        }
    };
    const ended = new Promise((resolve) => (recorder.onstop = resolve));
    recorder.start(onPiece && PIECE_MS);

    function whole() {
        const type = recorder.mimeType.split(';')[0];

        return new File(pieces, `voice.${type.split('/')[1] ?? 'webm'}`, { type });
    }

    async function stop() {
        if (recorder.state !== 'inactive') {
            recorder.stop();
        }
        await ended;
    }

    return {
        drop: () => void stop(),
        async finish() {
            await stop();

            return whole();
        },
    };
}

export async function wordsOf(recording: File) {
    const form = new FormData();
    form.set('audio', recording);

    return (await send<{ text: string }>('POST', '/voice', form)).text.trim();
}

interface Piece {
    /** Nothing while this part of the answer is still being written. */
    sound: string | null;
    parts: number;
    letters: number[];
}

const WAIT_MS = 300;

function pause(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        const stopped = () => {
            clearTimeout(timer);
            reject(new Error('stopped'));
        };
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', stopped);
            resolve();
        }, ms);
        signal.addEventListener('abort', stopped, { once: true });
    });
}

export const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';

/** One part of an answer, as soon as it is written and said. */
export async function loadPart(url: string, part: number, signal: AbortSignal): Promise<Piece & { sound: string }> {
    for (;;) {
        const { sound, ...piece } = await send<Piece>('POST', url, { part }, signal);
        if (sound !== null) {
            return { sound, ...piece };
        }
        await pause(WAIT_MS, signal);
    }
}

let playing: AbortController | undefined;

/** Reads an answer in a conversation, also while it is still being written. */
export async function readAloud(url: string, onSound: () => void, player: HTMLAudioElement): Promise<void> {
    playing?.abort();
    const { signal } = (playing = new AbortController());
    const load = (part: number) => loadPart(url, part, signal);
    player.play().catch(() => undefined);

    try {
        let next: ReturnType<typeof load> | undefined = load(0);
        for (let part = 1; next; part++) {
            const { sound, parts }: Awaited<typeof next> = await next;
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

const TICK_MS = 50;
const LEAST_LEVEL = 0.012;
const SPEECH_MS = 150;
const QUIET_MS = 1100;
/** Louder and longer than speech in a quiet room, or the voice of the answer would interrupt itself. */
const INTERRUPT = { level: 0.045, ms: 350 };
const STALE_MS = 15_000;
const LONELY_MS = 90_000;

/** One microphone and one player for a whole conversation, opened by a tap. */
export class Conversation {
    private readonly analyser: AnalyserNode;
    private readonly wave: Float32Array<ArrayBuffer>;
    private hum = LEAST_LEVEL;

    private constructor(
        private readonly stream: MediaStream,
        private readonly context: AudioContext,
        readonly player: HTMLAudioElement,
    ) {
        this.analyser = context.createAnalyser();
        this.analyser.fftSize = 1024;
        this.wave = new Float32Array(this.analyser.fftSize);
        context.createMediaStreamSource(stream).connect(this.analyser);
    }

    static async open() {
        const context = new AudioContext();
        const player = new Audio(SILENCE);
        void player.play().catch(() => undefined);

        return new Conversation(await microphone(), context, player);
    }

    close() {
        hush();
        this.stream.getTracks().forEach((track) => track.stop());
        void this.context.close();
    }

    level() {
        this.analyser.getFloatTimeDomainData(this.wave);
        const level = Math.sqrt(this.wave.reduce((sum, value) => sum + value * value, 0) / this.wave.length);
        // The usual noise of the room is learned quickly when it falls and slowly when it grows.
        this.hum += (level - this.hum) * (level < this.hum ? 0.2 : 0.004);

        return level;
    }

    /** The next thing the person says, or nothing after a long silence. */
    async hear(signal: AbortSignal, onEnd: () => void): Promise<string | undefined> {
        const since = Date.now();
        while (Date.now() - since < LONELY_MS) {
            const recording = capture(this.stream);
            try {
                if (await this.utterance(signal)) {
                    onEnd();
                    const words = await wordsOf(await recording.finish());
                    signal.throwIfAborted();
                    if (words) {
                        return words;
                    }
                }
            } finally {
                recording.drop();
            }
        }

        return undefined;
    }

    private async utterance(signal: AbortSignal) {
        const since = Date.now();
        let loud = 0;
        let last = 0;
        while (last > 0 || Date.now() - since < STALE_MS) {
            await pause(TICK_MS, signal);
            loud = this.level() > Math.max(LEAST_LEVEL, this.hum * 3) ? loud + TICK_MS : 0;
            if (loud >= SPEECH_MS) {
                last = Date.now();
            } else if (last > 0 && Date.now() - last > QUIET_MS) {
                return true;
            }
        }

        return false;
    }

    /** Resolves when the person begins to speak over the answer. */
    async interrupted(signal: AbortSignal) {
        for (let loud = 0; loud < INTERRUPT.ms;) {
            await pause(TICK_MS, signal);
            loud = this.level() > Math.max(INTERRUPT.level, this.hum * 6) ? loud + TICK_MS : 0;
        }
    }
}
