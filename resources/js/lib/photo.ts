import type { PercentCrop } from 'react-image-crop';
import { t } from '@/lib/i18n';

export interface Look {
    turns: number;
    tilt: number;
    flip: boolean;
    crop?: PercentCrop;
    /** The width of the result in dots. Without it the picture keeps its own. */
    width?: number;
    light: number;
    contrast: number;
    color: number;
    /** From -100 to 100, where 0 changes nothing, as all below. */
    shadows: number;
    highlights: number;
    warmth: number;
    text: string;
    textSize: number;
    /** The middle of the words, as shares of the picture. */
    textAt: { x: number; y: number };
    textColor: string;
}

export type Tones = Pick<Look, 'light' | 'contrast' | 'color' | 'shadows' | 'highlights' | 'warmth'>;

export const AS_IS: Look = {
    turns: 0,
    tilt: 0,
    flip: false,
    light: 100,
    contrast: 100,
    color: 100,
    shadows: 0,
    highlights: 0,
    warmth: 0,
    text: '',
    textSize: 8,
    textAt: { x: 0.5, y: 0.9 },
    textColor: '#ffffff',
};

// Safari draws nothing on a larger canvas.
const MOST_DOTS = 16_000_000;

/** The size of the picture after its turns, before the crop. */
export function whole(image: HTMLImageElement, look: Look) {
    const { naturalWidth: width, naturalHeight: height } = image;

    return look.turns % 2 === 0 ? { width, height } : { width: height, height: width };
}

function frame(image: HTMLImageElement, look: Look, crop = look.crop) {
    const { width, height } = whole(image, look);

    return crop
        ? {
              x: (crop.x * width) / 100,
              y: (crop.y * height) / 100,
              width: (crop.width * width) / 100,
              height: (crop.height * height) / 100,
          }
        : { x: 0, y: 0, width, height };
}

export function outcome(image: HTMLImageElement, look: Look) {
    const { width, height } = frame(image, look);
    const scale = Math.min((look.width ?? width) / width, Math.sqrt(MOST_DOTS / (width * height)));

    return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

interface PaintOptions {
    /** The longest side of a preview. */
    most?: number;
    /** Leaves the parts outside of the crop, so that the frame can be moved over them. */
    uncropped?: boolean;
}

export function paint(canvas: HTMLCanvasElement, image: HTMLImageElement, look: Look, options: PaintOptions = {}) {
    const source = { width: image.naturalWidth, height: image.naturalHeight };
    const full = whole(image, look);
    const part = options.uncropped ? { x: 0, y: 0, ...full } : frame(image, look);
    const out = options.uncropped ? full : outcome(image, look);
    const scale = Math.min(1, (options.most ?? Infinity) / Math.max(out.width, out.height));
    canvas.width = Math.max(1, Math.round(out.width * scale));
    canvas.height = Math.max(1, Math.round(out.height * scale));

    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.imageSmoothingQuality = 'high';
    context.scale(canvas.width / part.width, canvas.height / part.height);
    context.translate(full.width / 2 - part.x, full.height / 2 - part.y);
    const angle = (look.tilt * Math.PI) / 180;
    // A tilted picture grows a little, so that no empty corners are seen.
    const zoom =
        Math.cos(Math.abs(angle)) +
        Math.sin(Math.abs(angle)) * Math.max(full.width / full.height, full.height / full.width);
    context.rotate(angle);
    context.scale(look.flip ? -zoom : zoom, zoom);
    context.rotate((look.turns * Math.PI) / 2);
    context.drawImage(image, -source.width / 2, -source.height / 2);
    context.resetTransform();
    recolor(context, look);
    if (!options.uncropped) {
        write(context, look);
    }
}

const sameTones = (look: Look) =>
    (['light', 'contrast', 'color', 'shadows', 'highlights', 'warmth'] as const).every(
        (name) => look[name] === AS_IS[name],
    );

function toneOf(look: Look, gain: number) {
    const tone = new Uint8ClampedArray(256);
    for (let value = 0; value < 256; value++) {
        const lit = Math.min(1, (value * look.light * gain) / 25_500);
        // Each bends only its own end and leaves black and white where they are.
        const bent =
            lit +
            (look.shadows / 100) * 2.4 * lit * (1 - lit) ** 3 +
            (look.highlights / 100) * 2.4 * lit ** 3 * (1 - lit);
        tone[value] = (bent * 255 - 127.5) * (look.contrast / 100) + 127.5;
    }

    return tone;
}

function recolor(context: CanvasRenderingContext2D, look: Look) {
    if (sameTones(look)) {
        return;
    }
    const { width, height } = context.canvas;
    const picture = context.getImageData(0, 0, width, height);
    const { data } = picture;
    const warm = (look.warmth / 100) * 0.22;
    const [reds, greens, blues] = [1 + warm, 1 + warm * 0.15, 1 - warm].map((gain) => toneOf(look, gain));
    const color = look.color / 100;
    for (let at = 0; at < data.length; at += 4) {
        const red = reds[data[at]];
        const green = greens[data[at + 1]];
        const blue = blues[data[at + 2]];
        const grey = 0.213 * red + 0.715 * green + 0.072 * blue;
        data[at] = grey + (red - grey) * color;
        data[at + 1] = grey + (green - grey) * color;
        data[at + 2] = grey + (blue - grey) * color;
    }
    context.putImageData(picture, 0, 0);
}

function isLight(hex: string) {
    const [red, green, blue] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

    return 0.213 * red + 0.715 * green + 0.072 * blue > 140;
}

const within = (value: number, least: number, most: number) => Math.max(least, Math.min(value, Math.max(least, most)));

function write(context: CanvasRenderingContext2D, look: Look) {
    const words = look.text.trim();
    if (!words) {
        return;
    }
    const { width, height } = context.canvas;
    const edge = Math.min(width, height) * 0.06;
    const size = (Math.min(width, height) * look.textSize) / 100;
    context.font = `600 ${size}px ${getComputedStyle(document.body).fontFamily}`;
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = look.textColor;
    context.shadowColor = isLight(look.textColor) ? 'rgb(0 0 0 / 0.55)' : 'rgb(255 255 255 / 0.55)';
    context.shadowBlur = size * 0.3;

    const lines = words.split('\n').flatMap((line) => wrap(context, line, width - edge * 2));
    const step = size * 1.2;
    const tall = lines.length * step;
    const half = Math.max(...lines.map((line) => context.measureText(line).width)) / 2;
    const middle = within(look.textAt.x * width, edge + half, width - edge - half);
    const top = within(look.textAt.y * height - tall / 2, edge, height - edge - tall);
    lines.forEach((line, index) => context.fillText(line, middle, top + step * (index + 0.5)));
}

function wrap(context: CanvasRenderingContext2D, line: string, most: number) {
    const lines = [''];
    for (const word of line.split(' ')) {
        const longer = `${lines.at(-1)} ${word}`.trim();
        if (lines.at(-1) && context.measureText(longer).width > most) {
            lines.push(word);
        } else {
            lines[lines.length - 1] = longer;
        }
    }

    return lines;
}

export function toFile(canvas: HTMLCanvasElement, name: string, mime: string): Promise<File> {
    // Only these keep their clear parts.
    const type = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    const stem = name.replace(/\.[a-z]{3,4}$/i, '');

    return new Promise((resolve, reject) => {
        canvas.toBlob(
            (blob) =>
                blob
                    ? resolve(new File([blob], `${stem}.${type === 'image/jpeg' ? 'jpg' : 'png'}`, { type }))
                    : reject(new Error(t('The picture is too large for this browser.'))),
            type,
            0.92,
        );
    });
}

export interface Stroke {
    /** A share of the picture's width. */
    size: number;
    points: { x: number; y: number }[];
}

const MASK_SIDE = 1024;

export function brush(context: CanvasRenderingContext2D, strokes: Stroke[], color: string) {
    const { width, height } = context.canvas;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = color;
    for (const { size, points } of strokes) {
        context.lineWidth = size * width;
        context.beginPath();
        context.moveTo(points[0].x * width, points[0].y * height);
        for (const { x, y } of points) {
            context.lineTo(x * width, y * height);
        }
        context.stroke();
    }
}

export async function mask(strokes: Stroke[], { width, height }: { width: number; height: number }) {
    const canvas = document.createElement('canvas');
    const scale = MASK_SIDE / Math.max(width, height);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const context = canvas.getContext('2d')!;
    context.fillRect(0, 0, canvas.width, canvas.height);
    brush(context, strokes, 'white');

    return toFile(canvas, 'place', 'image/png');
}
