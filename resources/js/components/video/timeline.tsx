import { memo, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';

import { Spinner } from '@/components/ui/spinner';
import { t } from '@/lib/i18n';
import { lengthOf, peaksOf, stillsOf, type Clip, type Still } from '@/lib/video';
import { cn } from 'cn';

export const SHORTEST = 0.2;

const TRACK_HEIGHT = 64;
const UNKNOWN_WIDTH = 96;
const PEAKS = 1200;
const TICK_ROOM = 72;
/** Two ends of 20, 40 between them and the border. */
const FINGER_ROOM = 84;
const touch = matchMedia('(pointer: coarse)');
const TICKS = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];

export const time = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;

interface TimelineProps {
    clips: Clip[];
    open: number;
    at: number;
    isSound: boolean;
    /** One shows the whole work at once. */
    zoom: number;
    onSeek: (at: number) => void;
    onOpen: (index: number, at: number) => void;
    onCut: (index: number, patch: Partial<Clip>) => void;
    onMove: (index: number, by: number) => void;
}

interface Grip {
    what: 'from' | 'to' | 'clip';
    index: number;
    x: number;
    clip: Clip;
    /** The scales stay while the ends move, or they would run away from the pointer. */
    scale: number;
    own: number;
}

export function Timeline({ clips, open, at, isSound, zoom, onSeek, onOpen, onCut, onMove }: TimelineProps) {
    const box = useRef<HTMLDivElement>(null);
    const [room, setRoom] = useState(0);
    const [taken, setGrip] = useState<Grip>();
    // The clip may be deleted with a key while it is held.
    const grip = taken && clips[taken.index]?.key === taken.clip.key ? taken : undefined;
    if (taken && !grip) {
        setGrip(undefined);
    }
    /** The end of a drag is a click for the browser, and it must not move the line. */
    const moved = useRef(false);
    const whole = lengthOf(clips);
    const unknown = clips.filter((clip) => clip.length === 0).length;
    const fits = whole > 0 ? Math.max(1, room - unknown * UNKNOWN_WIDTH) / whole : 1;
    const scale = grip?.scale ?? fits * zoom;
    const step = TICKS.find((tick) => tick * scale >= TICK_ROOM) ?? 600;
    const scaleOf = (clip: Clip) => {
        if (grip && grip.what !== 'clip' && clip === clips[grip.index]) {
            return grip.own;
        }

        return touch.matches && clip.length > 0 ? Math.max(scale, FINGER_ROOM / (clip.to - clip.from)) : scale;
    };
    const widthOf = (clip: Clip) => (clip.length === 0 ? UNKNOWN_WIDTH : (clip.to - clip.from) * scaleOf(clip));
    const placeOf = (moment: number) => {
        let left = moment;
        let x = 0;
        for (const clip of clips) {
            const long = clip.to - clip.from;
            if (left <= long) {
                return x + left * scaleOf(clip);
            }
            left -= long;
            x += widthOf(clip);
        }

        return x;
    };
    const momentAt = (place: number) => {
        let left = place;
        let moment = 0;
        for (const clip of clips) {
            const wide = widthOf(clip);
            if (left <= wide) {
                return clip.length === 0 ? moment : moment + left / scaleOf(clip);
            }
            left -= wide;
            moment += clip.to - clip.from;
        }

        return whole;
    };
    /** The start follows the pointer too, so what stands after the clip stays where it is. */
    const pushed = grip?.what === 'from' ? (clips[grip.index].from - grip.clip.from) * grip.own : 0;
    const pushedFrom = grip ? lengthOf(clips.slice(0, grip.index)) : 0;
    const line = placeOf(at) + pushed;

    useLayoutEffect(() => {
        const watcher = new ResizeObserver(([entry]) => setRoom(entry.contentRect.width));
        watcher.observe(box.current!);

        return () => watcher.disconnect();
    }, []);

    // While it plays, the line stays in sight.
    useEffect(() => {
        const node = box.current!;
        if (line < node.scrollLeft || line > node.scrollLeft + node.clientWidth) {
            node.scrollLeft = line - 24;
        }
    }, [line]);

    const seek = (event: PointerEvent) => {
        const place = event.currentTarget.getBoundingClientRect();
        onSeek(momentAt(Math.max(0, event.clientX - place.left)));
    };

    const handle = {
        take: (event: PointerEvent, what: Grip['what'], index: number) => {
            event.stopPropagation();
            event.currentTarget.setPointerCapture(event.pointerId);
            moved.current = false;
            setGrip({ what, index, x: event.clientX, clip: clips[index], scale, own: scaleOf(clips[index]) });
        },
        drag: (event: PointerEvent) => {
            if (!grip) {
                return;
            }
            const by = (event.clientX - grip.x) / grip.own;
            const { clip, index, what } = grip;
            if (what === 'from') {
                onCut(index, { from: Math.max(0, Math.min(clip.from + by, clip.to - SHORTEST)) });
            } else if (what === 'to') {
                onCut(index, { to: Math.min(clip.length, Math.max(clip.to + by, clip.from + SHORTEST)) });
            } else {
                const next = by > 0 ? 1 : -1;
                const neighbor = clips[index + next];
                if (neighbor && Math.abs(event.clientX - grip.x) > widthOf(neighbor) / 2 + 8) {
                    moved.current = true;
                    onMove(index, next);
                    setGrip({ ...grip, index: index + next, x: grip.x + next * widthOf(neighbor) });
                }
            }
        },
        drop: () => setGrip(undefined),
    };

    return (
        <div
            ref={box}
            className="overflow-x-auto overflow-y-hidden px-3 pb-3 select-none [scrollbar-width:thin]"
            onPointerMove={handle.drag}
            onPointerUp={handle.drop}
            onPointerCancel={handle.drop}
        >
            <div className="relative" style={{ width: clips.reduce((sum, clip) => sum + widthOf(clip), 0) }}>
                <div
                    className="relative h-7 cursor-ew-resize touch-none text-[11px] text-muted-foreground tabular-nums"
                    onPointerDown={(event) => {
                        event.currentTarget.setPointerCapture(event.pointerId);
                        seek(event);
                    }}
                    onPointerMove={(event) => event.buttons === 1 && seek(event)}
                >
                    {Array.from({ length: Math.floor((whole - 24 / scale) / step) + 1 }, (_, index) => (
                        <span
                            key={index}
                            className="absolute bottom-1 border-s ps-1 leading-4"
                            style={{ left: placeOf(index * step) + (index * step >= pushedFrom ? pushed : 0) }}
                        >
                            {time(index * step).replace(/\.0$/, '')}
                        </span>
                    ))}
                </div>
                <ol aria-label={t('Clips')} className="flex">
                    {clips.map((clip, index) => (
                        <li
                            key={clip.key}
                            className={cn(
                                'group/clip relative shrink-0 overflow-hidden rounded-lg border-2 border-background bg-accent',
                                index === open && 'border-brand',
                                grip?.what === 'clip' && grip.index === index && 'opacity-80',
                            )}
                            style={{
                                width: widthOf(clip),
                                height: TRACK_HEIGHT,
                                marginInlineStart: grip?.index === index ? pushed : 0,
                            }}
                        >
                            <button
                                type="button"
                                aria-label={t('Show :name', { name: clip.name })}
                                aria-pressed={index === open}
                                className="absolute inset-0 size-full cursor-grab touch-pan-x"
                                onPointerDown={(event) => handle.take(event, 'clip', index)}
                                onClick={(event) => {
                                    if (moved.current && event.detail !== 0) {
                                        return;
                                    }
                                    const place = event.currentTarget.getBoundingClientRect();
                                    const inside =
                                        event.detail === 0 ? 0 : (event.clientX - place.left) / scaleOf(clip);
                                    onOpen(index, inside);
                                }}
                            >
                                {clip.length === 0 ? (
                                    <Spinner className="m-auto" />
                                ) : (
                                    <Strip clip={clip} scale={scaleOf(clip)} isSound={isSound} />
                                )}
                            </button>
                            {index === open &&
                                clip.length > 0 &&
                                (['from', 'to'] as const).map((end) => (
                                    <span
                                        key={end}
                                        data-end={end}
                                        className={cn(
                                            'absolute inset-y-0 grid w-3 cursor-ew-resize touch-none place-items-center bg-brand pointer-coarse:w-5',
                                            end === 'from' ? 'start-0' : 'end-0',
                                        )}
                                        onPointerDown={(event) => handle.take(event, end, index)}
                                    >
                                        <span className="h-5 w-0.5 rounded-full bg-brand-foreground" />
                                    </span>
                                ))}
                        </li>
                    ))}
                </ol>
                <div
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground"
                    style={{ left: line }}
                >
                    <span className="absolute top-0 left-1/2 size-3 -translate-x-1/2 rounded-full rounded-b-xs bg-foreground" />
                </div>
            </div>
        </div>
    );
}

const MOST_KEPT = 12;
const drawn = new Map<string, Promise<Still[] | number[]>>();

function pictureOf(uid: string, isSound: boolean) {
    const known = drawn.get(uid);
    if (known) {
        return known;
    }
    // Without the picture the ends can still be moved.
    const made = (isSound ? peaksOf(uid, PEAKS) : stillsOf(uid)).catch(() => {
        drawn.delete(uid);

        return [];
    });
    drawn.set(uid, made);
    if (drawn.size > MOST_KEPT) {
        drawn.delete(drawn.keys().next().value!);
    }

    return made;
}

const MOST_WIDTH = 8000;

/** The frames of a video or the waves of a recording, from the start of the clip to its end. */
const Strip = memo(function Strip({ clip, scale, isSound }: { clip: Clip; scale: number; isSound: boolean }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const [picture, setPicture] = useState<Still[] | number[]>([]);
    const { uid, from, to, length } = clip;

    useEffect(() => {
        let gone = false;
        void pictureOf(uid, isSound).then((made) => !gone && setPicture(made));

        return () => {
            gone = true;
        };
    }, [uid, isSound]);

    useLayoutEffect(() => {
        const node = canvas.current!;
        const wide = Math.min(MOST_WIDTH, (to - from) * scale);
        const dense = wide * devicePixelRatio > MOST_WIDTH ? 1 : devicePixelRatio;
        node.width = Math.max(1, wide * dense);
        node.height = TRACK_HEIGHT * dense;
        const context = node.getContext('2d')!;
        context.scale(dense, dense);
        const perDot = (to - from) / wide;
        if (typeof picture[0] === 'number') {
            context.fillStyle = getComputedStyle(node).color;
            for (let x = 0; x < wide; x += 3) {
                const place = Math.floor(((from + x * perDot) / length) * picture.length);
                const height = Math.max(2, ((picture as number[])[place] ?? 0) * (TRACK_HEIGHT - 16));
                context.fillRect(x, (TRACK_HEIGHT - height) / 2, 2, height);
            }
        } else if (picture.length > 0) {
            const stills = picture as Still[];
            const tile = (TRACK_HEIGHT * stills[0].picture.width) / stills[0].picture.height;
            for (let x = 0; x < wide; x += tile) {
                const moment = from + (x + tile / 2) * perDot;
                const nearest = stills.reduce((best, still) =>
                    Math.abs(still.at - moment) < Math.abs(best.at - moment) ? still : best,
                );
                context.drawImage(nearest.picture, x, 0, tile, TRACK_HEIGHT);
            }
        }
    }, [picture, from, to, length, scale]);

    return <canvas ref={canvas} className="pointer-events-none size-full text-brand" />;
});
