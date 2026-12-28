import { createAudioPlayer, type AudioPlayer, type AudioStatus } from 'expo-audio';
import { useSyncExternalStore } from 'react';

import { toast } from '@/components/toast';
import { reason } from '@/lib/api';
import { t } from '@/lib/i18n';
import { before, placeOf, type Parts } from '@/lib/track';
import { hush, listenMode, loadPart, onHush } from '@/lib/voice';

export const SPEEDS = [1, 1.25, 1.5, 1.75, 2, 0.75];
export const STEP = 15;
const LOOK_EVERY = 60;
const WAIT_LOOKS = 200;
const SILENCE_MS = 700;

export interface Speech {
    /** The answer that is read. */
    path: string;
    playing: boolean;
    /** The voice is being made. */
    loading: boolean;
    at: number;
    whole: number;
    speed: number;
}

interface Track extends Parts {
    path: string;
    abort: AbortController;
    sounds: Map<number, Promise<string>>;
    part: number;
    /** Where in the part to begin when its sound is ready. */
    share: number;
    at: number;
    playing: boolean;
    loading: boolean;
    /** The sound of this part was heard, so a silence after it is a call or a pulled plug. */
    sounded: boolean;
    /** The phone has stopped the sound, not the person. */
    cut: boolean;
}

const listeners = new Set<() => void>();
let audio: AudioPlayer | undefined;
let track: Track | undefined;
let speech: Speech | undefined;
let speed = 1;

function tell() {
    speech = track && {
        path: track.path,
        playing: track.playing,
        loading: track.loading,
        at: before(track, track.part) + track.at,
        whole: before(track, track.letters.length),
        speed,
    };
    listeners.forEach((listener) => listener());
}

function soundOf(open: Track, part: number) {
    let sound = open.sounds.get(part);
    if (!sound) {
        sound = loadPart(open.path, part, open.abort.signal, `part-${part}`).then(({ uri, letters }) => {
            open.letters = letters;

            return uri;
        });
        // A part that did not come is asked for again the next time.
        sound.catch(() => open.sounds.delete(part));
        open.sounds.set(part, sound);
    }

    return sound;
}

async function goTo(open: Track, part: number, share = 0) {
    Object.assign(open, { part, share, at: 0, loading: true, sounded: false });
    audio?.pause();
    tell();
    try {
        const uri = await soundOf(open, part);
        if (track === open && open.part === part) {
            if (!audio) {
                audio = createAudioPlayer(null, { updateInterval: 200 });
                audio.addListener('playbackStatusUpdate', follow);
            }
            audio.replace({ uri });
            await ready(open, part);
        }
    } catch (error) {
        if (track === open && open.part === part && !open.abort.signal.aborted) {
            player.close();
            toast(reason(error));
        }
    }
}

/** The length of a sound is known a moment after it was given to the player. */
async function ready(open: Track, part: number) {
    for (let look = 0; look < WAIT_LOOKS; look++) {
        await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY));
        if (track !== open || open.part !== part || !audio) {
            return;
        }
        const { isLoaded, duration, currentTime } = audio.currentStatus;
        // Until the new sound takes its place, the player still tells of the one before.
        if (isLoaded && duration > 0 && currentTime < 0.5) {
            return begin(open, part, duration);
        }
    }
    throw new Error(t('Something went wrong. Please try again.'));
}

function begin(open: Track, part: number, duration: number) {
    open.seconds[part] = duration;
    open.loading = false;
    if (open.share > 0) {
        open.at = open.share * duration;
        void audio?.seekTo(open.at);
    }
    audio?.setPlaybackRate(speed);
    if (open.playing) {
        audio?.play();
    }
    tell();
    if (part + 1 < open.letters.length) {
        void soundOf(open, part + 1).catch(() => undefined);
    }
}

function follow(status: AudioStatus) {
    if (!track || track.loading) {
        return;
    }
    if (status.didJustFinish) {
        return track.part + 1 < track.letters.length ? void goTo(track, track.part + 1) : player.close();
    }
    track.at = status.currentTime;
    if (status.playing) {
        track.sounded = true;
        track.playing ||= track.cut;
        track.cut = false;
    } else if (track.playing && track.sounded) {
        setTimeout(notice, SILENCE_MS, track, track.part);
    }
    tell();
}

/** A sound also falls silent for a moment by itself, when it begins or goes to another place. */
function notice(open: Track, part: number) {
    if (track !== open || open.part !== part || open.loading || !open.playing || !audio) {
        return;
    }
    const { playing, isBuffering } = audio.currentStatus;
    if (!playing && !isBuffering) {
        Object.assign(open, { playing: false, cut: true });
        tell();
    }
}

/** Reads one answer at a time, with a pause and a way to any place. */
export const player = {
    open: async (path: string) => {
        hush();
        player.close();
        const open: Track = {
            path,
            abort: new AbortController(),
            sounds: new Map(),
            letters: [],
            seconds: [],
            part: 0,
            share: 0,
            at: 0,
            playing: true,
            loading: true,
            sounded: false,
            cut: false,
        };
        track = open;
        tell();
        await listenMode(false);
        if (track === open) {
            await goTo(open, 0);
        }
    },
    toggle: () => {
        if (!track) {
            return;
        }
        track.playing = !track.playing;
        track.sounded = false;
        track.cut = false;
        if (!track.loading) {
            if (track.playing) {
                audio?.play();
            } else {
                audio?.pause();
            }
        }
        tell();
    },
    seek: (to: number) => {
        if (!track || track.letters.length === 0) {
            return;
        }
        const { part, share } = placeOf(track, to);
        const length = track.seconds[part];
        if (part === track.part && !track.loading && length) {
            track.at = share * length;
            void audio?.seekTo(track.at);
            tell();
        } else {
            void goTo(track, part, share);
        }
    },
    skip: (seconds: number) => speech && player.seek(speech.at + seconds),
    faster: () => {
        speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
        audio?.setPlaybackRate(speed);
        tell();
    },
    close: () => {
        if (track) {
            track.abort.abort();
            track = undefined;
            audio?.pause();
            tell();
        }
    },
};

onHush(player.close);

function subscribe(listener: () => void) {
    listeners.add(listener);

    return () => void listeners.delete(listener);
}

export const useSpeech = () => useSyncExternalStore(subscribe, () => speech);

/** Only the answer that begins or ends to sound is drawn again. */
export const useSounds = (path: string) => useSyncExternalStore(subscribe, () => speech?.path === path);
