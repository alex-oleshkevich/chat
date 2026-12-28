import {
    AudioModule,
    createAudioPlayer,
    RecordingPresets,
    requestRecordingPermissionsAsync,
    setAudioModeAsync,
    type AudioPlayer,
    type AudioRecorder,
} from 'expo-audio';
import { File } from 'expo-file-system';

import { hear, send } from '@/lib/api';
import { copyAt } from '@/lib/copies';
import { t } from '@/lib/i18n';

const OPTIONS = {
    ...RecordingPresets.HIGH_QUALITY,
    sampleRate: 24_000,
    numberOfChannels: 1,
    bitRate: 32_000,
    isMeteringEnabled: true,
};
const LONGEST_MS = 10 * 60_000;

export async function listenMode(on: boolean) {
    await setAudioModeAsync({ allowsRecording: on, playsInSilentMode: true, interruptionMode: 'doNotMix' });
}

async function allowMicrophone() {
    const { granted } = await requestRecordingPermissionsAsync();
    if (!granted) {
        throw new Error(t('Allow the microphone for this app in the settings of the phone.'));
    }
}

async function record(): Promise<AudioRecorder> {
    await listenMode(true);
    const recorder = new AudioModule.AudioRecorder(OPTIONS);
    await recorder.prepareToRecordAsync();
    recorder.record();

    return recorder;
}

async function finish(recorder: AudioRecorder) {
    await recorder.stop();
    const { uri } = recorder;
    if (!uri) {
        return '';
    }
    try {
        return (await hear(uri)).trim();
    } finally {
        new File(uri).delete();
        recorder.release();
    }
}

async function drop(recorder: AudioRecorder) {
    if (recorder.isRecording) {
        await recorder.stop();
    }
    const file = recorder.uri ? new File(recorder.uri) : undefined;
    if (file?.exists) {
        file.delete();
    }
    recorder.release();
}

export interface Dictation {
    /** Ends the recording and gives its words. */
    finish: () => Promise<string>;
    drop: () => void;
}

export async function dictate(onLimit: () => void): Promise<Dictation> {
    await allowMicrophone();
    hush();
    const recorder = await record();
    const limit = setTimeout(onLimit, LONGEST_MS);

    return {
        finish: async () => {
            clearTimeout(limit);
            try {
                return await finish(recorder);
            } finally {
                await listenMode(false);
            }
        },
        drop: () => {
            clearTimeout(limit);
            void drop(recorder).then(() => listenMode(false));
        },
    };
}

function pause(ms: number, signal: AbortSignal) {
    return new Promise<void>((resolve, reject) => {
        const stopped = () => {
            clearTimeout(timer);
            reject(new Error('stopped'));
        };
        if (signal.aborted) {
            return reject(new Error('stopped'));
        }
        const timer = setTimeout(() => {
            signal.removeEventListener('abort', stopped);
            resolve();
        }, ms);
        signal.addEventListener('abort', stopped, { once: true });
    });
}

interface Piece {
    /** Nothing while this part of the answer is still being written. */
    sound: string | null;
    parts: number;
    letters: number[];
}

const WAIT_MS = 300;

let player: AudioPlayer | undefined;
let playing: AbortController | undefined;

const others: (() => void)[] = [];

/** What else stops when the person begins to speak or another sound begins. */
export const onHush = (stop: () => void) => void others.push(stop);

export function hush() {
    playing?.abort();
    others.forEach((stop) => stop());
}

/** Reads an answer aloud part by part. Only one answer sounds at a time. */
export async function readAloud(path: string, onSound: () => void = () => undefined): Promise<void> {
    playing?.abort();
    const { signal } = (playing = new AbortController());
    // Two names in turn, because one still sounds.
    const load = (part: number) => loadPart(path, part, signal, `answer-${part % 2}`);

    try {
        await listenMode(false);
        let next: ReturnType<typeof load> | undefined = load(0);
        for (let part = 1; next; part++) {
            const { uri, parts }: Awaited<typeof next> = await next;
            next = part < parts ? load(part) : undefined;
            next?.catch(() => undefined);
            onSound();
            await play(uri, signal);
        }
    } catch (error) {
        if (!signal.aborted) {
            throw error;
        }
    }
}

/** A part of an answer as a file, as soon as its voice is made. */
export async function loadPart(path: string, part: number, signal: AbortSignal, name: string) {
    for (;;) {
        const { sound, ...about } = await send<Piece>('POST', path, { part }, signal);
        if (sound !== null) {
            return { ...about, uri: keep(sound, name) };
        }
        await pause(WAIT_MS, signal);
    }
}

// The players of phones read files and not data addresses.
function keep(sound: string, name: string) {
    const [head, data] = sound.split(',');
    const ending = head.includes('wav') ? 'wav' : head.includes('ogg') ? 'ogg' : 'mp3';
    const file = copyAt('voice', `${name}.${ending}`);
    file.create({ overwrite: true });
    file.writeSync(data, { encoding: 'base64' });

    return file.uri;
}

function play(uri: string, signal: AbortSignal) {
    const sounding = (player ??= createAudioPlayer());

    return new Promise<void>((resolve, reject) => {
        const stopped = () => {
            sounding.pause();
            end();
            reject(new Error('stopped'));
        };
        const watching = sounding.addListener('playbackStatusUpdate', ({ didJustFinish }) => {
            if (didJustFinish) {
                end();
                resolve();
            }
        });
        const end = () => {
            watching.remove();
            signal.removeEventListener('abort', stopped);
        };
        if (signal.aborted) {
            return stopped();
        }
        signal.addEventListener('abort', stopped, { once: true });
        sounding.replace({ uri });
        sounding.play();
    });
}

const TICK_MS = 60;
const LEAST_LEVEL = 0.02;
const SPEECH_MS = 180;
const QUIET_MS = 1200;
const STALE_MS = 15_000;
const LONELY_MS = 90_000;

/** Listens for one thing the person says after another. */
export class Ear {
    private hum = LEAST_LEVEL;
    level = 0;

    static async open() {
        await allowMicrophone();
        hush();

        return new Ear();
    }

    /** The next thing the person says, or nothing after a long silence. */
    async hear(signal: AbortSignal, onEnd: () => void): Promise<string | undefined> {
        const since = Date.now();
        while (Date.now() - since < LONELY_MS) {
            const recorder = await record();
            let used = false;
            try {
                if (await this.utterance(recorder, signal)) {
                    onEnd();
                    used = true;
                    const words = await finish(recorder);
                    if (signal.aborted) {
                        throw new Error('stopped');
                    }
                    if (words) {
                        return words;
                    }
                }
            } finally {
                this.level = 0;
                if (!used) {
                    await drop(recorder);
                }
            }
        }

        return undefined;
    }

    private async utterance(recorder: AudioRecorder, signal: AbortSignal) {
        const since = Date.now();
        let loud = 0;
        let last = 0;
        while (last > 0 || Date.now() - since < STALE_MS) {
            await pause(TICK_MS, signal);
            this.level = 10 ** ((recorder.getStatus().metering ?? -160) / 20);
            // The usual noise of the room is learned quickly when it falls and slowly when it grows.
            this.hum += (this.level - this.hum) * (this.level < this.hum ? 0.2 : 0.004);
            loud = this.level > Math.max(LEAST_LEVEL, this.hum * 3) ? loud + TICK_MS : 0;
            if (loud >= SPEECH_MS) {
                last = Date.now();
            } else if (last > 0 && Date.now() - last > QUIET_MS) {
                return true;
            }
        }

        return false;
    }

    close() {
        hush();
        void listenMode(false);
    }
}
