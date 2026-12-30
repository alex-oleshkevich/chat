import { Head, router } from '@inertiajs/react';
import {
    ArrowLeftIcon,
    ArrowRightIcon,
    CopyIcon,
    DownloadIcon,
    MaximizeIcon,
    PauseIcon,
    PlayIcon,
    PlusIcon,
    ScissorsIcon,
    SkipBackIcon,
    Trash2Icon,
    UploadIcon,
    Volume2Icon,
    VolumeXIcon,
} from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState, type ChangeEvent } from 'react';
import { toast } from 'sonner';

import { Back } from '@/components/back';
import { IconButton } from '@/components/icon-button';
import { Slider } from '@/components/slider';
import { Part, StepsBack, Studio } from '@/components/studio';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { SHORTEST, time, Timeline } from '@/components/video/timeline';
import { reason, upload } from '@/lib/http';
import { t } from '@/lib/i18n';
import { useHistory } from '@/lib/use-history';
import { join, joinSound, lengthOf, measure, peaksOf, whyNotVideo, type Clip } from '@/lib/video';
import type { FileCard } from '@/types';

type Source = Pick<FileCard, 'uid' | 'name'>;

interface VideoProps {
    video: FileCard;
    others: Source[];
}

const NEAR = 0.01;

const clipOf = ({ uid, name }: Source): Clip => ({ key: crypto.randomUUID(), uid, name, from: 0, to: 0, length: 0 });

export default function VideoPage(props: VideoProps) {
    return <Editor key={props.video.uid} {...props} />;
}

function Editor({ video, others }: VideoProps) {
    const isSound = video.kind === 'audio';
    const [done, setDone] = useState<number>();
    const busy = done !== undefined;
    const history = useHistory(() => ({ clips: [clipOf(video)], smooth: false }), busy);
    const { clips, smooth } = history.now;
    const [open, setOpen] = useState(0);
    const [at, setAt] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(false);
    const [zoom, setZoom] = useState(1);
    const [cannot, setCannot] = useState<string>();
    const player = useRef<HTMLVideoElement & HTMLAudioElement>(null);
    const picker = useRef<HTMLInputElement>(null);
    /** Where the player must stand once the file of the clip opens. */
    const wanted = useRef(0);

    const index = Math.min(open, clips.length - 1);
    const shown = clips[index];
    const whole = lengthOf(clips);
    const known = clips.every((clip) => clip.length > 0);
    const touched = smooth || clips.length > 1 || clips.some((clip) => clip.from > 0 || clip.to < clip.length);
    const before = (place: number) => lengthOf(clips.slice(0, place));

    useEffect(() => {
        if (!isSound) {
            void whyNotVideo().then(setCannot);
        }
    }, [isSound]);

    /** Shows the moment of the clip's file, whichever file is open now. */
    function show(place: number, moment: number, all = clips) {
        wanted.current = moment;
        setOpen(place);
        setAt(lengthOf(all.slice(0, place)) + moment - all[place].from);
        if (all[place].uid === shown.uid && player.current) {
            player.current.currentTime = moment;
        }
    }

    function stop() {
        player.current?.pause();
        setPlaying(false);
    }

    function changeClips(next: Clip[], kind?: string) {
        history.change((now) => ({ ...now, clips: next }), kind);
    }

    const handle = {
        opened: async (told: number) => {
            player.current!.currentTime = wanted.current;
            if (playing) {
                void player.current!.play();
            }
            if (shown.length === 0) {
                await handle.measured(shown.uid, told);
            }
        },
        measured: async (uid: string, told: number) => {
            try {
                const length = Number.isFinite(told) ? told : await measure(uid);
                history.correct((now) => ({
                    ...now,
                    clips: now.clips.map((clip) =>
                        clip.uid === uid && clip.length === 0 ? { ...clip, length, to: length } : clip,
                    ),
                }));
            } catch {
                toast.error(isSound ? t('This recording did not open.') : t('This video did not open.'));
            }
        },
        seek: (moment: number) => {
            let place = 0;
            let left = moment;
            while (place < clips.length - 1 && left >= clips[place].to - clips[place].from) {
                left -= clips[place].to - clips[place].from;
                place += 1;
            }
            show(place, Math.min(clips[place].from + left, clips[place].to));
        },
        toggle: () => {
            if (playing) {
                return stop();
            }
            setPlaying(true);
            if (at >= whole - 0.05) {
                handle.seek(0);
            }
            void player.current?.play();
        },
        cut: (place: number, patch: Partial<Clip>) => {
            stop();
            const next = clips.map((clip, position) => (position === place ? { ...clip, ...patch } : clip));
            changeClips(next, `cut ${clips[place].key} ${Object.keys(patch).join()}`);
            show(place, patch.from ?? patch.to ?? next[place].from, next);
        },
        move: (place: number, by: number) => {
            stop();
            const next = [...clips];
            next.splice(place + by, 0, ...next.splice(place, 1));
            changeClips(next, 'move');
            show(place + by, next[place + by].from, next);
        },
        split: () => {
            const moment = shown.from + at - before(index);
            if (moment - shown.from < SHORTEST || shown.to - moment < SHORTEST) {
                return;
            }
            stop();
            const next = clips.toSpliced(
                index,
                1,
                { ...shown, to: moment },
                { ...shown, key: crypto.randomUUID(), from: moment },
            );
            changeClips(next);
            show(index + 1, moment, next);
        },
        copy: () => {
            changeClips(clips.toSpliced(index + 1, 0, { ...shown, key: crypto.randomUUID() }));
        },
        drop: () => {
            if (clips.length === 1) {
                return;
            }
            stop();
            const next = clips.toSpliced(index, 1);
            const place = Math.min(index, next.length - 1);
            changeClips(next);
            show(place, next[place].from, next);
        },
        add: (source: Source) => {
            const same = clips.find((clip) => clip.uid === source.uid && clip.length > 0);
            changeClips([...clips, { ...clipOf(source), length: same?.length ?? 0, to: same?.length ?? 0 }]);
        },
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
            stop();
            setDone(0);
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

    // The events of the player come four times a second, too rarely to end a clip on its last frame.
    const follow = useEffectEvent(() => {
        const node = player.current;
        if (!node || node.readyState < 2 || node.seeking) {
            return;
        }
        if (node.currentTime < shown.to - 0.02 && !node.ended) {
            return setAt(before(index) + node.currentTime - shown.from);
        }
        if (index + 1 < clips.length) {
            show(index + 1, clips[index + 1].from);
        } else {
            stop();
            setAt(whole);
        }
    });
    useEffect(() => {
        if (!playing) {
            return;
        }
        let frame = 0;
        const tick = () => {
            follow();
            frame = requestAnimationFrame(tick);
        };
        tick();

        return () => cancelAnimationFrame(frame);
    }, [playing]);

    // Undoing may leave less of the work than the place where it stood.
    const settle = useEffectEvent(() => {
        const moment = shown.from + at - before(index);
        if (!playing && known && (at > whole + NEAR || moment < shown.from - NEAR || moment > shown.to + NEAR)) {
            handle.seek(Math.min(at, whole));
        }
    });
    useEffect(() => settle(), [clips]);

    // Added clips are measured at once, not when their turn to play comes.
    const measureAll = useEffectEvent((uids: string[]) => uids.forEach((uid) => void handle.measured(uid, NaN)));
    const unmeasured = [...new Set(clips.filter((clip) => clip.length === 0).map((clip) => clip.uid))].join();
    useEffect(() => {
        if (unmeasured) {
            measureAll(unmeasured.split(','));
        }
    }, [unmeasured]);

    const press = useEffectEvent((event: KeyboardEvent) => {
        const onTool = (event.target as Element).closest('input, textarea, [role=menu], [role=alertdialog]');
        const onButton = (event.target as Element).closest('button, a');
        if (onTool || event.ctrlKey || event.metaKey || event.altKey || busy) {
            return;
        }
        if (event.code === 'Space' && !onButton) {
            event.preventDefault();
            handle.toggle();
        }
        if (event.code === 'KeyS') {
            handle.split();
        }
        if (event.code === 'Delete' || event.code === 'Backspace') {
            handle.drop();
        }
        if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
            stop();
            handle.seek(Math.max(0, Math.min(whole, at + (event.code === 'ArrowLeft' ? -0.1 : 0.1))));
        }
    });
    useEffect(() => {
        const listener = (event: KeyboardEvent) => press(event);
        addEventListener('keydown', listener);

        return () => removeEventListener('keydown', listener);
    }, []);

    const media = {
        ref: player,
        src: `/files/${shown.uid}`,
        muted,
        onLoadedMetadata: (event: { currentTarget: HTMLMediaElement }) =>
            void handle.opened(event.currentTarget.duration),
    };
    const ends = [
        {
            label: t('Start'),
            value: shown.from,
            set: (from: number) => ({ from }),
            least: 0,
            most: shown.to - SHORTEST,
        },
        {
            label: t('End'),
            value: shown.to,
            set: (to: number) => ({ to }),
            least: shown.from + SHORTEST,
            most: shown.length,
        },
    ];

    return (
        <Studio
            title={video.name}
            lead={<Back unsaved={known && touched && !busy} />}
            tools={<StepsBack {...history} />}
            actions={
                <>
                    <IconButton
                        label={t('Download')}
                        nativeButton={false}
                        render={<a href={`/files/${video.uid}?download=true`} download />}
                    >
                        <DownloadIcon />
                    </IconButton>
                    <Button size="sm" disabled={busy || !known || !touched || !!cannot} onClick={handle.save}>
                        {busy && <Spinner />}
                        {busy && !isSound ? `${Math.round(done * 100)}%` : t('Save')}
                    </Button>
                </>
            }
            panel={
                <>
                    {cannot && (
                        <p role="alert" className="border-b p-4 text-destructive">
                            {cannot}
                        </p>
                    )}
                    <Part title={t('Clip')} about={shown.name}>
                        <div className="grid grid-cols-2 gap-3">
                            {ends.map(({ label, value, set, least, most }) => (
                                <label key={label} className="flex flex-col gap-1 text-[13px]">
                                    {label}
                                    <Input
                                        type="number"
                                        min={0}
                                        max={shown.length}
                                        step={0.1}
                                        disabled={shown.length === 0}
                                        value={Number(value.toFixed(1))}
                                        onChange={(event) =>
                                            handle.cut(
                                                index,
                                                set(Math.max(least, Math.min(most, event.target.valueAsNumber || 0))),
                                            )
                                        }
                                    />
                                </label>
                            ))}
                        </div>
                        <div className="grid grid-cols-2 gap-2 pointer-coarse:@max-2xs:grid-cols-1">
                            <Button variant="outline" size="sm" disabled={shown.length === 0} onClick={handle.split}>
                                <ScissorsIcon />
                                {t('Split')}
                            </Button>
                            <Button variant="outline" size="sm" onClick={handle.copy}>
                                <CopyIcon />
                                {t('Repeat')}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={index === 0}
                                onClick={() => handle.move(index, -1)}
                            >
                                <ArrowLeftIcon />
                                {t('Earlier')}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={index === clips.length - 1}
                                onClick={() => handle.move(index, 1)}
                            >
                                <ArrowRightIcon />
                                {t('Later')}
                            </Button>
                            <Button
                                variant="outline"
                                size="sm"
                                className="col-span-full text-destructive"
                                disabled={clips.length === 1}
                                onClick={handle.drop}
                            >
                                <Trash2Icon />
                                {t('Remove')}
                            </Button>
                        </div>
                    </Part>
                    {isSound && (
                        <Part title={t('Whole recording')}>
                            <label className="flex min-h-8 items-center justify-between gap-3 pointer-coarse:min-h-11">
                                {t('Begin and end quietly')}
                                <Switch
                                    checked={smooth}
                                    onCheckedChange={(next) => history.change((now) => ({ ...now, smooth: next }))}
                                />
                            </label>
                        </Part>
                    )}
                    <Part
                        title={t('How it works')}
                        about={t(
                            'Drag the ends of a clip to cut it, and the clip itself to move it. The keys: space plays, S splits, Delete removes.',
                        )}
                    />
                </>
            }
            dock={
                <>
                    <div className="flex h-12 items-center gap-1 px-3 low:h-10 pointer-coarse:overflow-x-auto pointer-coarse:*:shrink-0">
                        <IconButton label={t('To the beginning')} onClick={() => handle.seek(0)}>
                            <SkipBackIcon />
                        </IconButton>
                        <IconButton
                            label={playing ? t('Pause') : t('Play')}
                            variant="default"
                            className="rounded-full"
                            disabled={!known || busy}
                            onClick={handle.toggle}
                        >
                            {playing ? <PauseIcon className="fill-current" /> : <PlayIcon className="fill-current" />}
                        </IconButton>
                        <IconButton
                            label={muted ? t('With sound') : t('Without sound')}
                            onClick={() => setMuted(!muted)}
                        >
                            {muted ? <VolumeXIcon /> : <Volume2Icon />}
                        </IconButton>
                        <p className="ps-2 text-[13px] tabular-nums">
                            {time(at)}{' '}
                            <span className="text-muted-foreground pointer-coarse:@max-md:hidden">/ {time(whole)}</span>
                        </p>
                        <div className="ms-auto w-28 max-sm:hidden [&_span]:sr-only">
                            <Slider label={t('Zoom')} value={zoom} min={1} max={12} step={0.5} onChange={setZoom} />
                        </div>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <Button variant="outline" size="sm" className="max-sm:ms-auto" disabled={busy} />
                                }
                            >
                                <PlusIcon />
                                <span className="pointer-coarse:@max-sm:sr-only">
                                    {isSound ? t('Add a recording') : t('Add a video')}
                                </span>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                align="end"
                                side="top"
                                className="max-h-[min(20rem,var(--available-height))] w-72"
                            >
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
                    </div>
                    <Timeline
                        clips={clips}
                        open={index}
                        at={at}
                        isSound={isSound}
                        zoom={zoom}
                        onSeek={(moment) => {
                            stop();
                            handle.seek(moment);
                        }}
                        onOpen={(place, inside) => {
                            stop();
                            show(place, Math.min(clips[place].from + inside, clips[place].to));
                        }}
                        onCut={handle.cut}
                        onMove={handle.move}
                    />
                    <input
                        ref={picker}
                        type="file"
                        accept={isSound ? 'audio/*' : 'video/*'}
                        aria-label={isSound ? t('Add a recording') : t('Add a video')}
                        className="hidden"
                        onChange={handle.pick}
                    />
                </>
            }
        >
            <Head title={video.name} />
            <div className="absolute inset-0 grid place-items-center">
                {isSound ? (
                    <div className="absolute inset-6 m-auto max-h-36 low:inset-1 max-w-4xl">
                        <Waveform key={shown.uid} clip={shown} />
                        <audio key={shown.uid} {...media} />
                    </div>
                ) : (
                    <>
                        <video
                            key={shown.uid}
                            {...media}
                            playsInline
                            className="absolute inset-0 size-full object-contain p-6 low:p-1"
                            onClick={handle.toggle}
                        />
                        <IconButton
                            label={t('On the whole screen')}
                            variant="outline"
                            className="absolute end-3 bottom-3 low:bottom-1"
                            onClick={() => openWhole(player.current!)}
                        >
                            <MaximizeIcon />
                        </IconButton>
                    </>
                )}
            </div>
            {busy && (
                <div role="status" className="absolute inset-0 grid place-items-center bg-background/70 font-medium">
                    <span className="flex items-center gap-2">
                        <Spinner />
                        {isSound ? t('Saving') : `${t('Saving')} ${Math.round(done * 100)}%`}
                    </span>
                </div>
            )}
        </Studio>
    );
}

/** An iPhone shows only a video itself on the whole screen, and only by its own name for it. */
function openWhole(node: HTMLVideoElement & { webkitEnterFullscreen?: () => void }) {
    if ('requestFullscreen' in node) {
        void node.requestFullscreen();
    } else {
        (node as { webkitEnterFullscreen?: () => void }).webkitEnterFullscreen?.();
    }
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
        <svg viewBox={`0 0 ${BARS * 3} 100`} preserveAspectRatio="none" aria-hidden className="size-full">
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
