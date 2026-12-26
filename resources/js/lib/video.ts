import {
    ALL_FORMATS,
    AudioBufferSink,
    AudioBufferSource,
    BufferTarget,
    CanvasSink,
    CanvasSource,
    getFirstEncodableAudioCodec,
    getFirstEncodableVideoCodec,
    Input,
    Mp4OutputFormat,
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
async function soundOf(clips: Clip[], inputs: Input[]) {
    const mix = new OfflineAudioContext(2, Math.ceil(lengthOf(clips) * SOUND_RATE), SOUND_RATE);
    let start = 0;
    let heard = false;
    for (const [index, clip] of clips.entries()) {
        const track = await inputs[index].getPrimaryAudioTrack();
        if (track && (await track.canDecode())) {
            heard = true;
            for await (const { buffer, timestamp } of new AudioBufferSink(track).buffers(clip.from, clip.to)) {
                const piece = mix.createBufferSource();
                piece.buffer = buffer;
                piece.connect(mix.destination);
                const skipped = Math.max(0, clip.from - timestamp);
                const at = Math.max(clip.from, timestamp);
                piece.start(start + at - clip.from, skipped, Math.max(0, clip.to - at));
            }
        }
        start += clip.to - clip.from;
    }

    return heard ? mix.startRendering() : undefined;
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
            throw new Error(t('This browser cannot save video. Try a newer Chrome, Edge or Safari.'));
        }
        const canvas = new OffscreenCanvas(width, height);
        const context = canvas.getContext('2d')!;
        const picture = new CanvasSource(canvas, { codec, quality: QUALITY_HIGH });
        output.addVideoTrack(picture);

        const sound = await soundOf(clips, inputs);
        const voice = sound && (await getFirstEncodableAudioCodec(format.getSupportedAudioCodecs()));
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
