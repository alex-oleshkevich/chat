import {
    ALL_FORMATS,
    AudioBufferSink,
    AudioBufferSource,
    BufferTarget,
    canEncodeAudio,
    CanvasSink,
    CanvasSource,
    getFirstEncodableAudioCodec,
    getFirstEncodableVideoCodec,
    Input,
    Mp4OutputFormat,
    OggOutputFormat,
    Output,
    QUALITY_HIGH,
    UrlSource,
} from 'mediabunny';

import { t } from '@/lib/i18n';

export interface Clip {
    key: string;
    uid: string;
    name: string;
    from: number;
    to: number;
    length: number;
}

const SOUND_RATE = 48_000;
const MOST_SIDE = 1920;

const even = (side: number) => Math.round(side / 2) * 2;

const opened = (uid: string) =>
    new Input({ formats: ALL_FORMATS, source: new UrlSource(new URL(`/files/${uid}`, location.href)) });

/** Recordings made by a browser do not say how long they are. */
export async function measure(uid: string) {
    const input = opened(uid);
    try {
        return await input.computeDuration();
    } finally {
        input.dispose();
    }
}

export const lengthOf = (clips: Clip[]) => clips.reduce((sum, clip) => sum + clip.to - clip.from, 0);

/** One track for the whole film, so clips with different sound, or with none, fit together. */
async function soundOf(clips: Clip[], inputs: Input[], fade = 0) {
    const mix = new OfflineAudioContext(2, Math.ceil(lengthOf(clips) * SOUND_RATE), SOUND_RATE);
    const whole = lengthOf(clips);
    const volume = mix.createGain();
    volume.connect(mix.destination);
    if (fade > 0) {
        volume.gain.setValueAtTime(0, 0);
        volume.gain.linearRampToValueAtTime(1, Math.min(fade, whole / 2));
        volume.gain.setValueAtTime(1, Math.max(whole - fade, whole / 2));
        volume.gain.linearRampToValueAtTime(0, whole);
    }
    let start = 0;
    let heard = false;
    for (const [index, clip] of clips.entries()) {
        const track = await inputs[index].getPrimaryAudioTrack();
        if (track && (await track.canDecode())) {
            heard = true;
            for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(clip.from, clip.to)) {
                const piece = mix.createBufferSource();
                piece.buffer = buffer;
                piece.connect(volume);
                const skipped = Math.max(0, clip.from - timestamp);
                const at = Math.max(clip.from, timestamp);
                piece.start(start + at - clip.from, skipped, Math.max(0, clip.to - at));
            }
        }
        start += clip.to - clip.from;
    }

    return heard ? mix.startRendering() : undefined;
}

const cannotSaveSound = () => t('This browser cannot save sound. Try a newer Chrome, Edge or Safari.');

const FADE_SECONDS = 1.5;

/** Cuts the clips and joins them into one recording. */
export async function joinSound(clips: Clip[], name: string, smooth: boolean) {
    const inputs = clips.map((clip) => opened(clip.uid));
    try {
        const sound = await soundOf(clips, inputs, smooth ? FADE_SECONDS : 0);
        // Everything plays AAC, but not every browser can make it.
        const aac = await canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SOUND_RATE });
        const format = aac ? new Mp4OutputFormat() : new OggOutputFormat();
        const codec = aac ? 'aac' : await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs());
        if (!sound || !codec) {
            throw new Error(cannotSaveSound());
        }
        const output = new Output({ format, target: new BufferTarget() });
        const speaker = new AudioBufferSource({ codec, quality: QUALITY_HIGH });
        output.addAudioTrack(speaker);
        await output.start();
        await speaker.add(sound);
        speaker.close();
        await output.finalize();
        const [ending, type] = aac ? ['m4a', 'audio/mp4'] : ['ogg', 'audio/ogg'];

        return new File([output.target.buffer!], `${name}.${ending}`, { type });
    } finally {
        inputs.forEach((input) => input.dispose());
    }
}

const PEAK_RATE = 8000;

/** How loud the recording is at every one of `count` places, from 0 to 1. */
export async function peaksOf(uid: string, count: number, signal?: AbortSignal) {
    const bytes = await (await fetch(`/files/${uid}`, { signal })).arrayBuffer();
    const samples = (await new OfflineAudioContext(1, 1, PEAK_RATE).decodeAudioData(bytes)).getChannelData(0);
    const step = Math.max(1, Math.floor(samples.length / count));
    const peaks = Array.from({ length: count }, (_, place) =>
        samples.subarray(place * step, (place + 1) * step).reduce((most, value) => Math.max(most, Math.abs(value)), 0),
    );
    const loudest = Math.max(0.01, ...peaks);

    return peaks.map((peak) => peak / loudest);
}

export interface Still {
    at: number;
    picture: HTMLCanvasElement | OffscreenCanvas;
}

const STILL_HEIGHT = 112;
const MOST_STILLS = 40;

/** Small pictures along the whole video, about one for every second. */
export async function stillsOf(uid: string): Promise<Still[]> {
    const input = opened(uid);
    try {
        const track = await input.getPrimaryVideoTrack();
        if (!track || !(await track.canDecode())) {
            return [];
        }
        const length = await input.computeDuration();
        const count = Math.max(4, Math.min(MOST_STILLS, Math.ceil(length)));
        const places = Array.from({ length: count }, (_, index) => ((index + 0.5) * length) / count);
        const stills: Still[] = [];
        for await (const frame of new CanvasSink(track, { height: STILL_HEIGHT }).canvasesAtTimestamps(places)) {
            if (frame) {
                stills.push({ at: frame.timestamp, picture: frame.canvas });
            }
        }

        return stills;
    } finally {
        input.dispose();
    }
}

const cannotSaveVideo = () => t('This browser cannot save video. Try a newer Chrome, Edge or Safari.');

/** Tells before the work starts that this browser cannot finish it. */
export async function whyNotVideo() {
    const codec =
        'VideoEncoder' in window &&
        (await getFirstEncodableVideoCodec(new Mp4OutputFormat().getSupportedVideoCodecs()));

    return codec ? undefined : cannotSaveVideo();
}

/** Cuts the clips and joins them into one MP4. The first clip gives the size of the picture. */
export async function join(clips: Clip[], name: string, onProgress: (part: number) => void) {
    const inputs = clips.map((clip) => opened(clip.uid));
    try {
        const tracks = await Promise.all(inputs.map((input) => input.getPrimaryVideoTrack()));
        const first = tracks[0];
        if (!first || tracks.some((track) => !track)) {
            throw new Error(t('This file has no picture.'));
        }
        const [wide, high] = [await first.getDisplayWidth(), await first.getDisplayHeight()];
        const scale = Math.min(1, MOST_SIDE / Math.max(wide, high));
        const [width, height] = [even(wide * scale), even(high * scale)];

        const format = new Mp4OutputFormat();
        const output = new Output({ format, target: new BufferTarget() });
        const codec = await getFirstEncodableVideoCodec(format.getSupportedVideoCodecs(), { width, height });
        if (!codec) {
            throw new Error(cannotSaveVideo());
        }
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext('2d')!;
        const picture = new CanvasSource(canvas, { codec, quality: QUALITY_HIGH });
        output.addVideoTrack(picture);

        const sound = await soundOf(clips, inputs);
        const voice = sound && (await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs()));
        if (sound && !voice) {
            throw new Error(cannotSaveSound());
        }
        const speaker = voice && new AudioBufferSource({ codec: voice, quality: QUALITY_HIGH });
        if (speaker) {
            output.addAudioTrack(speaker);
        }
        await output.start();
        if (speaker) {
            await speaker.add(sound);
            speaker.close();
        }

        const whole = lengthOf(clips);
        let start = 0;
        for (const [index, clip] of clips.entries()) {
            const sink = new CanvasSink(tracks[index]!, { width, height, fit: 'contain', poolSize: 2 });
            for await (const frame of sink.canvases(clip.from, clip.to)) {
                const at = Math.max(frame.timestamp, clip.from);
                const until = Math.min(frame.timestamp + frame.duration, clip.to);
                if (until <= at) {
                    continue;
                }
                context.fillRect(0, 0, width, height);
                context.drawImage(frame.canvas, 0, 0);
                await picture.add(start + at - clip.from, until - at);
                onProgress((start + until - clip.from) / whole);
            }
            start += clip.to - clip.from;
        }
        picture.close();
        await output.finalize();

        return new File([output.target.buffer!], name, { type: 'video/mp4' });
    } finally {
        inputs.forEach((input) => input.dispose());
    }
}
