import { useSyncExternalStore } from 'react';

import { send } from '@/lib/http';
import { loadPart, SILENCE } from '@/lib/voice';

export const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];
export const STEP = 15;
const SPEED_KEY = 'voice-speed';
/** How fast voices usually read. It is needed only until the first part is heard. */
const LETTERS_A_SECOND = 15;

export interface Speech {
    url: string;
    playing: boolean;
    /** The voice is being made. */
    loading: boolean;
    at: number;
    whole: number;
    speed: number;
}

interface Track {
    url: string;
    audio: HTMLAudioElement;
    abort: AbortController;
    onError: (error: unknown) => void;
    sounds: Map<number, Promise<string>>;
    /** Letters in every part. */
    letters: number[];
    /** Seconds in the parts that were already heard. */
    seconds: (number | undefined)[];
    part: number;
    playing: boolean;
    loading: boolean;
}

const listeners = new Set<() => void>();
let track: Track | undefined;
let speech: Speech | undefined;

function savedSpeed() {
    const speed = Number(localStorage.getItem(SPEED_KEY));

    return SPEEDS.includes(speed) ? speed : 1;
}

function secondsOf({ letters, seconds }: Track, part: number) {
    const known = seconds.reduce<number>((sum, value) => sum + (value ?? 0), 0);
    const read = letters.reduce((sum, count, index) => sum + (seconds[index] === undefined ? 0 : count), 0);
    const pace = known > 0 && read > 0 ? known / read : 1 / LETTERS_A_SECOND;

    return seconds[part] ?? (letters[part] ?? 0) * pace;
}

function before(open: Track, part: number) {
    return Array.from({ length: part }, (_, index) => secondsOf(open, index)).reduce((sum, value) => sum + value, 0);
}

function tell() {
    speech = track && {
        url: track.url,
        playing: track.playing,
        loading: track.loading,
        at: before(track, track.part) + (track.loading ? 0 : track.audio.currentTime),
        whole: before(track, track.letters.length),
        speed: track.audio.defaultPlaybackRate,
    };
    if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = speech ? (speech.playing ? 'playing' : 'paused') : 'none';
    }
    listeners.forEach((listener) => listener());
}

function soundOf(open: Track, part: number) {
    let sound = open.sounds.get(part);
    if (!sound) {
        sound = loadPart(open.url, part, open.abort.signal).then((piece) => {
            open.letters = piece.letters;

            return piece.sound;
        });
        // A part that did not come is asked for again the next time.
        sound.catch(() => open.sounds.delete(part));
        open.sounds.set(part, sound);
    }

    return sound;
}

/** Goes to a part. The share is the place in it, as its length is not known until it comes. */
async function goTo(open: Track, part: number, share = 0) {
    open.part = part;
    open.loading = true;
    open.audio.pause();
    tell();
    try {
        const sound = await soundOf(open, part);
        if (track !== open || open.part !== part) {
            return;
        }
        await new Promise((resolve, reject) => {
            open.audio.onloadedmetadata = resolve;
            open.audio.onerror = reject;
            open.audio.src = sound;
        });
        const { duration } = open.audio;
        if (Number.isFinite(duration)) {
            open.seconds[part] = duration;
            open.audio.currentTime = share * duration;
        }
        open.loading = false;
        if (open.playing) {
            await open.audio.play();
        }
        tell();
        if (part + 1 < open.letters.length) {
            void soundOf(open, part + 1);
        }
    } catch (error) {
        // Another part or another answer took the place of this one.
        if (track === open && open.part === part && !(error instanceof DOMException && error.name === 'AbortError')) {
            player.close();
            open.onError(error);
        }
    }
}

/** Reads one answer at a time, with a pause and a way to any place. */
export const player = {
    open: (url: string, onError: (error: unknown) => void) => {
        player.close();
        // Phones let only a player started by a tap make a sound, so it starts at once with silence.
        const audio = new Audio(SILENCE);
        audio.defaultPlaybackRate = audio.playbackRate = savedSpeed();
        void audio.play().catch(() => undefined);
        const open: Track = {
            url,
            audio,
            abort: new AbortController(),
            onError,
            sounds: new Map(),
            letters: [],
            seconds: [],
            part: 0,
            playing: true,
            loading: true,
        };
        track = open;
        audio.ontimeupdate = tell;
        audio.onended = () => {
            if (open.loading) {
                return;
            }
            if (open.part + 1 < open.letters.length) {
                void goTo(open, open.part + 1);
            } else {
                player.close();
            }
        };
        // A call or headphones that were taken off stop the sound without asking us.
        audio.onpause = () => {
            if (!open.loading && !audio.ended) {
                open.playing = false;
                tell();
            }
        };
        control();
        void goTo(open, 0);
    },
    toggle: () => (track?.playing ? player.pause() : player.play()),
    play: () => {
        if (track) {
            track.playing = true;
            if (!track.loading) {
                void track.audio.play().catch(() => undefined);
            }
            tell();
        }
    },
    pause: () => {
        if (track) {
            track.playing = false;
            track.audio.pause();
            tell();
        }
    },
    seek: (to: number) => {
        if (!track || track.letters.length === 0) {
            return;
        }
        let part = 0;
        let left = Math.max(0, to);
        while (part + 1 < track.letters.length && left >= secondsOf(track, part)) {
            left -= secondsOf(track, part);
            part += 1;
        }
        if (part === track.part && !track.loading) {
            track.audio.currentTime = Math.min(left, track.audio.duration - 0.05);
            tell();
        } else {
            void goTo(track, part, Math.min(0.99, left / (secondsOf(track, part) || 1)));
        }
    },
    skip: (seconds: number) => speech && player.seek(speech.at + seconds),
    faster: () => {
        if (track) {
            const { audio } = track;
            const next = SPEEDS[(SPEEDS.indexOf(audio.defaultPlaybackRate) + 1) % SPEEDS.length];
            audio.defaultPlaybackRate = audio.playbackRate = next;
            localStorage.setItem(SPEED_KEY, String(next));
            tell();
        }
    },
    close: () => {
        if (track) {
            const { audio, abort } = track;
            track = undefined;
            abort.abort();
            audio.onpause = audio.onended = audio.ontimeupdate = null;
            audio.pause();
            tell();
        }
    },
};

/** The buttons of the locked screen and of headphones. */
function control() {
    if (!('mediaSession' in navigator)) {
        return;
    }
    navigator.mediaSession.metadata = new MediaMetadata({ title: document.title });
    const actions: Partial<Record<MediaSessionAction, () => void>> = {
        play: player.play,
        pause: player.pause,
        stop: player.close,
        seekbackward: () => player.skip(-STEP),
        seekforward: () => player.skip(STEP),
    };
    for (const [action, act] of Object.entries(actions)) {
        try {
            navigator.mediaSession.setActionHandler(action as MediaSessionAction, act);
        } catch {
            // This browser does not know such a button.
        }
    }
}

function subscribe(listener: () => void) {
    listeners.add(listener);

    return () => listeners.delete(listener);
}

/** Only the answer that sounds is drawn again while it sounds. */
export function useSpeech(url: string) {
    return useSyncExternalStore(subscribe, () => (speech?.url === url ? speech : undefined));
}

/** Plays one sound that is still being made. Must be called by a tap. */
export async function playSample(url: string) {
    player.close();
    const audio = new Audio(SILENCE);
    void audio.play().catch(() => undefined);
    audio.src = (await send<{ sound: string }>('POST', url)).sound;
    await audio.play();
}
