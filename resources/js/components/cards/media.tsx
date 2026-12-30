import { DownloadIcon, PauseIcon, PlayIcon, ScissorsIcon } from 'lucide-react';
import { Link } from '@inertiajs/react';
import { useContext, useEffect, useRef, useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { t } from '@/lib/i18n';
import { cn } from 'cn';

import { CardPlace, clockText, Head, num, Shell } from './parts';
import type { Cards } from './types';

export function Video({ id, title, author, chapters }: Cards['video']) {
    const [from, setFrom] = useState<number>();

    return (
        <Shell>
            <div className="relative aspect-video bg-black">
                {from === undefined ? (
                    <button
                        type="button"
                        aria-label={t('Play :title', { title })}
                        className="group/play absolute inset-0 size-full"
                        onClick={() => setFrom(0)}
                    >
                        <img src={`/cards/video/${id}`} alt="" className="size-full object-cover" />
                        <span className="absolute inset-0 grid place-items-center bg-black/15 transition-colors group-hover/play:bg-black/30">
                            <span className="grid size-16 place-items-center rounded-full bg-white text-[#18181c] shadow-float">
                                <PlayIcon className="size-7 translate-x-0.5 fill-current" />
                            </span>
                        </span>
                    </button>
                ) : (
                    <iframe
                        key={from}
                        title={title}
                        src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&start=${Math.floor(from)}`}
                        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                        className="absolute inset-0 size-full"
                    />
                )}
            </div>
            <Head title={title} note={author} />
            {chapters.length > 0 && (
                <ol className="max-h-56 overflow-y-auto px-2.5 pb-2.5" tabIndex={0} aria-label={t('Chapters')}>
                    {chapters.map((chapter, index) => (
                        <li key={index}>
                            <button
                                type="button"
                                aria-pressed={from === chapter.at}
                                className="flex min-h-9 w-full items-center gap-3 rounded-lg px-2.5 text-start hover:bg-muted aria-pressed:bg-accent pointer-coarse:min-h-11"
                                onClick={() => setFrom(chapter.at)}
                            >
                                <span className="w-12 shrink-0 text-brand tabular-nums">{clockText(chapter.at)}</span>
                                {chapter.title}
                            </button>
                        </li>
                    ))}
                </ol>
            )}
        </Shell>
    );
}

export function BeforeAfter({ title, before, after }: Cards['before_after']) {
    const { files } = useContext(CardPlace);
    const [share, setShare] = useState(50);
    const picture = (uid: string) => (/^(\/|https?:|data:)/.test(uid) ? uid : `${files}/${uid}?small=true`);

    return (
        <Shell>
            <div dir="ltr" className="relative select-none has-focus-visible:outline-2 has-focus-visible:outline-ring">
                <img src={picture(after)} alt={t('After')} className="block max-h-[60dvh] w-full object-cover" />
                <img
                    src={picture(before)}
                    alt={t('Before')}
                    className="absolute inset-0 size-full object-cover"
                    style={{ clipPath: `inset(0 ${100 - share}% 0 0)` }}
                />
                <span
                    aria-hidden
                    className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgb(0_0_0/50%)]"
                    style={{ left: `${share}%` }}
                >
                    <span className="absolute top-1/2 left-1/2 grid size-10 -translate-1/2 place-items-center rounded-full bg-white text-[#18181c] shadow-float">
                        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth={2}>
                            <path d="M9 7l-5 5 5 5M15 7l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </span>
                </span>
                {[
                    { name: t('Before'), side: 'left-3', on: share > 18 },
                    { name: t('After'), side: 'right-3', on: share < 82 },
                ].map(({ name, side, on }) => (
                    <span
                        key={side}
                        aria-hidden
                        className={cn(
                            'pointer-events-none absolute bottom-3 rounded-lg bg-black/65 px-2.5 py-1 text-[13px] font-medium text-white transition-opacity',
                            side,
                            !on && 'opacity-0',
                        )}
                    >
                        {name}
                    </span>
                ))}
                <input
                    type="range"
                    min={0}
                    max={100}
                    value={share}
                    aria-label={t('How much of the first picture is seen')}
                    className="absolute inset-0 size-full cursor-ew-resize touch-pan-y opacity-0"
                    onChange={(event) => setShare(event.target.valueAsNumber)}
                />
            </div>
            <Head title={title} />
        </Shell>
    );
}

const BARS = 72;
const SPEEDS = [1, 1.25, 1.5, 2];

/** The rules of the site let no page load a `data:` address. */
async function soundOf(src: string, signal: AbortSignal) {
    return src.startsWith('data:')
        ? Uint8Array.from(atob(src.slice(src.indexOf(',') + 1)), (letter) => letter.charCodeAt(0)).buffer
        : (await fetch(src, { signal })).arrayBuffer();
}

async function loudness(src: string, signal: AbortSignal) {
    const bytes = await soundOf(src, signal);
    const sound = await new OfflineAudioContext(1, 1, 22_050).decodeAudioData(bytes);
    const samples = sound.getChannelData(0);
    const size = Math.max(1, Math.floor(samples.length / BARS));
    const peaks = Array.from({ length: BARS }, (_, bar) => {
        let loudest = 0;
        for (let index = bar * size; index < (bar + 1) * size; index += 8) {
            loudest = Math.max(loudest, Math.abs(samples[index] ?? 0));
        }

        return loudest;
    });
    const most = Math.max(0.01, ...peaks);

    return { length: sound.duration, peaks: peaks.map((peak) => peak / most) };
}

interface SoundProps {
    src: string;
    name: string;
    /** A page to cut it. */
    edit?: string;
    /** Only the button, the picture of the sound and its length. */
    bare?: boolean;
}

export function Sound({ src, name, edit, bare }: SoundProps) {
    const player = useRef<HTMLAudioElement>(null);
    const [wave, setWave] = useState<{ length: number; peaks: number[] }>();
    const [length, setLength] = useState(0);
    const [at, setAt] = useState(0);
    const [plays, setPlays] = useState(false);
    const [speed, setSpeed] = useState(1);
    const whole = Number.isFinite(length) && length > 0 ? length : (wave?.length ?? 0);

    useEffect(() => {
        const abort = new AbortController();
        // Without the picture of the sound the player still plays.
        loudness(src, abort.signal).then(setWave, () => undefined);

        return () => abort.abort();
    }, [src]);

    useEffect(() => {
        if (!plays) {
            return;
        }
        let frame = requestAnimationFrame(function follow() {
            setAt(player.current?.currentTime ?? 0);
            frame = requestAnimationFrame(follow);
        });

        return () => cancelAnimationFrame(frame);
    }, [plays]);

    function seek(to: number) {
        setAt(to);
        if (player.current) {
            player.current.currentTime = to;
        }
    }

    function faster() {
        const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
        setSpeed(next);
        if (player.current) {
            player.current.playbackRate = next;
        }
    }

    const audio = (
        <audio
            ref={player}
            src={src}
            preload="metadata"
            onLoadedMetadata={(event) => setLength(event.currentTarget.duration)}
            onPlay={(event) => {
                setPlays(true);
                for (const other of document.querySelectorAll('audio')) {
                    if (other !== event.currentTarget) {
                        other.pause();
                    }
                }
            }}
            onPause={() => setPlays(false)}
            onEnded={() => seek(0)}
        />
    );
    const wavePicture = (
        <div
            dir="ltr"
            className="relative flex h-9 min-w-0 flex-1 items-center gap-0.5 rounded-sm has-focus-visible:outline-2 has-focus-visible:outline-ring"
        >
            {Array.from({ length: BARS }, (_, bar) => (
                <i
                    key={bar}
                    className={cn(
                        'min-w-0 flex-1 rounded-full transition-[height] duration-300',
                        bar / BARS < at / (whole || 1) ? 'bg-brand' : 'bg-input',
                    )}
                    style={{ height: `${Math.max(9, (wave?.peaks[bar] ?? 0) * 100)}%` }}
                />
            ))}
            <input
                type="range"
                min={0}
                max={whole || 1}
                step={0.1}
                value={at}
                aria-label={t('Place in the recording')}
                aria-valuetext={clockText(at)}
                className="absolute inset-0 size-full cursor-pointer opacity-0"
                onChange={(event) => seek(event.target.valueAsNumber)}
            />
        </div>
    );
    const toggle = () => (plays ? player.current?.pause() : void player.current?.play());

    if (bare) {
        return (
            <div className="flex items-center gap-3">
                {audio}
                <IconButton
                    type="button"
                    label={plays ? t('Pause') : t('Play')}
                    variant="outline"
                    className="rounded-full"
                    onClick={toggle}
                >
                    {plays ? <PauseIcon className="fill-current" /> : <PlayIcon className="fill-current" />}
                </IconButton>
                {wavePicture}
                <span className="text-[13px] text-muted-foreground tabular-nums">
                    {clockText(Math.floor(at || whole))}
                </span>
            </div>
        );
    }

    return (
        <Shell className="p-4">
            {audio}
            <div className="flex items-center gap-4">
                <button
                    type="button"
                    aria-label={plays ? t('Pause') : t('Play')}
                    className="grid size-13 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground hover:bg-primary/85"
                    onClick={toggle}
                >
                    {plays ? (
                        <PauseIcon className="size-5.5 fill-current" />
                    ) : (
                        <PlayIcon className="size-5.5 translate-x-px fill-current" />
                    )}
                </button>
                <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1">
                        <h2 className="min-w-0 flex-1 truncate font-medium">{name}</h2>
                        <button
                            type="button"
                            aria-label={t('Speed :speed', { speed: num(speed, 2) })}
                            className="h-7 min-w-10 rounded-lg px-1.5 text-[13px] font-medium text-muted-foreground tabular-nums hover:bg-accent hover:text-foreground pointer-coarse:h-10"
                            onClick={faster}
                        >
                            {`${num(speed, 2)}×`}
                        </button>
                        {edit && (
                            <IconButton label={t('Cut or join')} nativeButton={false} render={<Link href={edit} />}>
                                <ScissorsIcon />
                            </IconButton>
                        )}
                        <IconButton
                            label={t('Download')}
                            nativeButton={false}
                            render={
                                <a href={src.startsWith('/files/') ? `${src}?download=true` : src} download={name} />
                            }
                        >
                            <DownloadIcon />
                        </IconButton>
                    </div>
                    <div className="flex">{wavePicture}</div>
                    <div className="mt-0.5 flex justify-between text-xs text-muted-foreground tabular-nums">
                        <span>{clockText(Math.floor(at))}</span>
                        <span>{whole > 0 && clockText(whole)}</span>
                    </div>
                </div>
            </div>
        </Shell>
    );
}
