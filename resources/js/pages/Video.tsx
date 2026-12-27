import { Head, Link, router } from '@inertiajs/react';
import { ArrowDownIcon, ArrowUpIcon, AudioLinesIcon, DownloadIcon, PlusIcon, UploadIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { toast } from 'sonner';

import { Bar, Title } from '@/components/app-layout';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Switch } from '@/components/ui/switch';
import { Spinner } from '@/components/ui/spinner';
import { reason, upload } from '@/lib/http';
import { t } from '@/lib/i18n';
import { join, joinSound, lengthOf, measure, peaksOf, whyNotVideo, type Clip } from '@/lib/video';
import type { FileCard } from '@/types';
import { cn } from 'cn';

type Source = Pick<FileCard, 'uid' | 'name'>;

interface VideoProps {
    video: FileCard;
    others: Source[];
}

const SHORTEST = 0.2;

const clipOf = ({ uid, name }: Source): Clip => ({ key: crypto.randomUUID(), uid, name, from: 0, to: 0, length: 0 });

const time = (seconds: number) => `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`;

export default function VideoPage(props: VideoProps) {
    return <Editor key={props.video.uid} {...props} />;
}

function Editor({ video, others }: VideoProps) {
    const isSound = video.kind === 'audio';
    const [smooth, setSmooth] = useState(false);
    const [clips, setClips] = useState(() => [clipOf(video)]);
    const [open, setOpen] = useState(0);
    const [done, setDone] = useState<number>();
    const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);
    const plays = useRef(false);
    const picker = useRef<HTMLInputElement>(null);
    const shown = clips[Math.min(open, clips.length - 1)];
    const known = clips.every((clip) => clip.length > 0);
    const touched = smooth || clips.length > 1 || clips.some((clip) => clip.from > 0 || clip.to < clip.length);
    const busy = done !== undefined;
    const [cannot, setCannot] = useState<string>();

    useEffect(() => {
        if (!isSound) {
            void whyNotVideo().then(setCannot);
        }
    }, [isSound]);

    const change = (key: string, patch: Partial<Clip>) =>
        setClips((all) => all.map((clip) => (clip.key === key ? { ...clip, ...patch } : clip)));

    const handle = {
        measured: async (clip: Clip, told: number) => {
            if (clip.length > 0) {
                return;
            }
            try {
                const length = Number.isFinite(told) ? told : await measure(clip.uid);
                change(clip.key, { length, to: length });
            } catch {
                toast.error(isSound ? t('This recording did not open.') : t('This video did not open.'));
            }
        },
        opened: () => {
            player.current!.currentTime = shown.from;
            if (plays.current) {
                void player.current!.play();
            }
        },
        played: () => {
            if (shown.length === 0 || player.current!.currentTime < shown.to || player.current!.paused) {
                return;
            }
            const next = open + 1 < clips.length ? open + 1 : 0;
            plays.current = next > 0;
            player.current!.pause();
            setOpen(next);
            if (next === open) {
                player.current!.currentTime = shown.from;
            }
        },
        cut: (index: number, patch: Partial<Clip>) => {
            change(clips[index].key, patch);
            plays.current = false;
            if (index === open) {
                player.current!.pause();
                player.current!.currentTime = patch.from ?? patch.to ?? 0;
            } else {
                setOpen(index);
            }
        },
        move: (index: number, by: number) => {
            const next = [...clips];
            next.splice(index + by, 0, ...next.splice(index, 1));
            setClips(next);
            setOpen(index + by);
        },
        drop: (index: number) => {
            setClips(clips.filter((_, place) => place !== index));
            setOpen(0);
        },
        add: (source: Source) => setClips((all) => [...all, clipOf(source)]),
        pick: async (event: ChangeEvent<HTMLInputElement>) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (!file) {
                return;
            }
            try {
                handle.add(await upload(file));
            } catch (error) {
                toast.error(reason(error));
            }
        },
        save: async () => {
            setDone(0);
            player.current?.pause();
            try {
                const name = video.name.replace(/\.[^.]+$/, '');
                const file = isSound ? await joinSound(clips, name, smooth) : await join(clips, `${name}.mp4`, setDone);
                const made = await upload(file, video.uid);
                toast.success(isSound ? t('Saved as a new recording') : t('Saved as a new video'));
                router.visit(`/${isSound ? 'sound' : 'video'}/${made.uid}`);
            } catch (error) {
                toast.error(reason(error));
                setDone(undefined);
            }
        },
    };

    return (
        <>
            <Head title={video.name} />
            <Bar>
                <Title>
                    <Link href="/library" className="font-normal text-muted-foreground hover:text-foreground">
                        {t('Library')}
                    </Link>
                    <span className="mx-2 font-normal text-muted-foreground">/</span>
                    {video.name}
                </Title>
                <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<a href={`/files/${video.uid}?download=true`} download />}
                >
                    <DownloadIcon />
                    <span className="max-sm:sr-only">{t('Download')}</span>
                </Button>
                <Button size="sm" disabled={busy || !known || !touched || !!cannot} onClick={handle.save}>
                    {busy && <Spinner />}
                    {busy && !isSound ? `${Math.round(done * 100)}%` : t('Save')}
                </Button>
            </Bar>
            <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 pb-8 md:px-6 lg:flex-row lg:overflow-hidden">
                <div className="flex min-h-[40dvh] min-w-0 flex-1 items-center justify-center rounded-2xl bg-muted lg:min-h-0">
                    {isSound ? (
                        <div className="flex w-full max-w-3xl flex-col gap-8 px-5">
                            <Waveform key={shown.uid} clip={shown} />
                            <audio
                                key={shown.key}
                                ref={player}
                                src={`/files/${shown.uid}`}
                                controls
                                className="w-full"
                                onLoadedMetadata={handle.opened}
                                onTimeUpdate={handle.played}
                            />
                        </div>
                    ) : (
                        <video
                            key={shown.key}
                            ref={player}
                            src={`/files/${shown.uid}`}
                            controls
                            playsInline
                            className="max-h-full max-w-full rounded-2xl"
                            onLoadedMetadata={handle.opened}
                            onTimeUpdate={handle.played}
                        />
                    )}
                </div>
                <aside className="flex shrink-0 flex-col gap-4 lg:w-88 lg:overflow-y-auto">
                    <div>
                        <h2 className="text-lg font-semibold tracking-tight">{t('Clips')}</h2>
                        <p className="text-muted-foreground">
                            {isSound
                                ? t('Drag the ends to cut. Clips play one after another and become one recording.')
                                : t('Drag the ends to cut. Clips play one after another and become one video.')}
                        </p>
                        {cannot && (
                            <p role="alert" className="mt-2 text-destructive">
                                {cannot}
                            </p>
                        )}
                    </div>
                    <ol className="flex flex-col gap-3">
                        {clips.map((clip, index) => (
                            <li
                                key={clip.key}
                                className={cn('rounded-2xl border p-3', index === open && 'border-foreground/40')}
                            >
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        aria-label={t('Show :name', { name: clip.name })}
                                        className="flex min-w-0 flex-1 items-center gap-3 text-start"
                                        onClick={() => {
                                            plays.current = false;
                                            setOpen(index);
                                        }}
                                    >
                                        {isSound && (
                                            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                                                <AudioLinesIcon className="size-5" />
                                            </span>
                                        )}
                                        <video
                                            src={`/files/${clip.uid}#t=0.1`}
                                            preload="metadata"
                                            muted
                                            hidden={isSound}
                                            tabIndex={-1}
                                            className="h-10 w-16 shrink-0 rounded-lg bg-muted object-cover"
                                            onLoadedMetadata={(event) =>
                                                handle.measured(clip, event.currentTarget.duration)
                                            }
                                        />
                                        <span className="truncate font-medium">{clip.name}</span>
                                    </button>
                                    {clips.length > 1 && (
                                        <>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={t('Earlier')}
                                                disabled={index === 0}
                                                onClick={() => handle.move(index, -1)}
                                            >
                                                <ArrowUpIcon />
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={t('Later')}
                                                disabled={index === clips.length - 1}
                                                onClick={() => handle.move(index, 1)}
                                            >
                                                <ArrowDownIcon />
                                            </Button>
                                            <Button
                                                variant="ghost"
                                                size="icon-sm"
                                                aria-label={t('Remove')}
                                                onClick={() => handle.drop(index)}
                                            >
                                                <XIcon />
                                            </Button>
                                        </>
                                    )}
                                </div>
                                <End
                                    label={t('Start')}
                                    value={clip.from}
                                    length={clip.length}
                                    onChange={(from) => handle.cut(index, { from: Math.min(from, clip.to - SHORTEST) })}
                                />
                                <End
                                    label={t('End')}
                                    value={clip.to}
                                    length={clip.length}
                                    onChange={(to) => handle.cut(index, { to: Math.max(to, clip.from + SHORTEST) })}
                                />
                            </li>
                        ))}
                    </ol>
                    <div className="flex items-center justify-between gap-3">
                        <DropdownMenu>
                            <DropdownMenuTrigger render={<Button variant="outline" disabled={busy} />}>
                                <PlusIcon />
                                {isSound ? t('Add a recording') : t('Add a video')}
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="max-h-80 w-72">
                                <DropdownMenuGroup>
                                    <DropdownMenuItem onClick={() => picker.current?.click()}>
                                        <UploadIcon />
                                        {t('From this device')}
                                    </DropdownMenuItem>
                                    {[video, ...others].map((source) => (
                                        <DropdownMenuItem key={source.uid} onClick={() => handle.add(source)}>
                                            <span className="truncate">{source.name}</span>
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuGroup>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        {known && <span className="tabular-nums">{time(lengthOf(clips))}</span>}
                    </div>
                    {isSound && (
                        <label className="flex min-h-11 items-center gap-3">
                            <Switch checked={smooth} onCheckedChange={setSmooth} />
                            {t('Begin and end quietly')}
                        </label>
                    )}
                    <input
                        ref={picker}
                        type="file"
                        accept={isSound ? 'audio/*' : 'video/*'}
                        aria-label={isSound ? t('Add a recording') : t('Add a video')}
                        className="hidden"
                        onChange={handle.pick}
                    />
                </aside>
            </div>
        </>
    );
}

const BARS = 160;

/** The recording as bars, where the part that stays is dark. */
function Waveform({ clip }: { clip: Clip }) {
    const [peaks, setPeaks] = useState<number[]>([]);
    useEffect(() => {
        const abort = new AbortController();
        // Without the picture the ends can still be cut by ear.
        peaksOf(clip.uid, BARS, abort.signal).then(setPeaks, () => undefined);

        return () => abort.abort();
    }, [clip.uid]);

    return (
        <svg viewBox={`0 0 ${BARS * 3} 100`} preserveAspectRatio="none" aria-hidden className="h-36 w-full">
            {peaks.map((peak, index) => {
                const at = (index / BARS) * clip.length;
                const height = Math.max(2, peak * 96);

                return (
                    <rect
                        key={index}
                        x={index * 3}
                        y={50 - height / 2}
                        width={2}
                        height={height}
                        rx={1}
                        className={at >= clip.from && at <= clip.to ? 'fill-brand' : 'fill-input'}
                    />
                );
            })}
        </svg>
    );
}

interface EndProps {
    label: string;
    value: number;
    length: number;
    onChange: (value: number) => void;
}

function End({ label, value, length, onChange }: EndProps) {
    return (
        <label className="mt-2 flex items-center gap-3 text-[13px]">
            <span className="w-14 shrink-0 text-muted-foreground">{label}</span>
            <input
                type="range"
                min={0}
                max={length}
                step={0.1}
                value={value}
                disabled={length === 0}
                className="min-w-0 flex-1 accent-foreground"
                onChange={(event) => onChange(event.target.valueAsNumber)}
            />
            <span className="w-14 text-end tabular-nums">{time(value)}</span>
        </label>
    );
}
