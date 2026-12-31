import { usePage } from '@inertiajs/react';
import {
    LoaderCircleIcon,
    MicIcon,
    PauseIcon,
    PlayIcon,
    RotateCcwIcon,
    RotateCwIcon,
    SquareIcon,
    Trash2Icon,
    Volume2Icon,
    XIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { clockText, num } from '@/components/cards/parts';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { reason } from '@/lib/http';
import { t } from '@/lib/i18n';
import { recordings } from '@/lib/kept-recording';
import { player, STEP, useSpeech } from '@/lib/player';
import { record, wordsOf, type Recording } from '@/lib/voice';
import { cn } from 'cn';

type Phase = 'idle' | 'busy' | 'on';

interface DictateButtonProps {
    /** Where the recording is kept until it is written down. */
    draftKey: string;
    onWords: (words: string) => void;
}

export function DictateButton({ draftKey, onWords }: DictateButtonProps) {
    const { voice } = usePage().props;
    const [phase, setPhase] = useState<Phase>('idle');
    const [kept, setKept] = useState<File>();
    const recording = useRef<Recording>(undefined);

    useEffect(() => () => recording.current?.drop(), []);

    useEffect(() => {
        let ignore = false;
        void recordings.read(draftKey).then((file) => !ignore && setKept(file));

        return () => {
            ignore = true;
        };
    }, [draftKey]);

    if (!voice?.hears) {
        return null;
    }

    const handle = {
        begin: async () => {
            player.pause();
            setPhase('busy');
            try {
                recording.current = await record(
                    () => void handle.finish(),
                    (soFar) => void recordings.keep(draftKey, soFar),
                );
                setPhase('on');
            } catch (error) {
                toast.error(reason(error));
                setPhase('idle');
            }
        },
        finish: async () => {
            setPhase('busy');
            const file = await recording.current?.finish();
            recording.current = undefined;
            if (file) {
                setKept(file);
                void recordings.keep(draftKey, file);
                await handle.write(file);
            }
        },
        write: async (file: File) => {
            setPhase('busy');
            try {
                const words = await wordsOf(file);
                handle.forget();
                if (words) {
                    onWords(words);
                } else {
                    toast(t('Nothing was heard.'));
                }
            } catch (error) {
                toast.error(reason(error), {
                    description: t('Your recording is kept. Write it down again when you are ready.'),
                });
            }
            setPhase('idle');
        },
        forget: () => {
            setKept(undefined);
            void recordings.forget(draftKey);
        },
    };

    if (kept && phase === 'idle') {
        return (
            <span className="flex items-center rounded-full bg-brand-soft text-brand">
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    title={t('Write down the kept recording')}
                    className="rounded-full pointer-coarse:h-11"
                    onClick={() => void handle.write(kept)}
                >
                    <MicIcon />
                    <span className="pointer-coarse:@max-sm:sr-only">{t('Write it down')}</span>
                </Button>
                <IconButton
                    type="button"
                    label={t('Delete the kept recording')}
                    className="rounded-full pointer-coarse:size-11"
                    onClick={handle.forget}
                >
                    <Trash2Icon />
                </IconButton>
            </span>
        );
    }

    return (
        <IconButton
            type="button"
            label={phase === 'on' ? t('Finish and write it down') : t('Say it by voice')}
            aria-pressed={phase === 'on'}
            disabled={phase === 'busy'}
            className={cn(
                'rounded-full pointer-coarse:size-11',
                phase === 'on' && 'bg-brand-soft text-brand hover:bg-brand-soft hover:text-brand',
            )}
            onClick={phase === 'on' ? handle.finish : handle.begin}
        >
            {phase === 'busy' && <LoaderCircleIcon className="animate-spin" />}
            {phase === 'on' && <SquareIcon className="size-3! fill-current" />}
            {phase === 'idle' && <MicIcon />}
        </IconButton>
    );
}

export function ReadAloudButton({ url }: { url: string }) {
    const { voice } = usePage().props;
    const speech = useSpeech(url);
    const sounds = speech !== undefined;

    useEffect(() => (sounds ? player.close : undefined), [sounds]);

    if (!voice?.speaks) {
        return null;
    }

    return (
        <IconButton
            label={t('Read aloud')}
            aria-pressed={sounds}
            className={cn(sounds && 'text-brand')}
            onClick={() => (sounds ? player.close() : player.open(url, (error) => toast.error(reason(error))))}
        >
            <Volume2Icon />
        </IconButton>
    );
}

/** Stays in sight while the answer that sounds is on the screen. */
export function SpeechBar({ url }: { url: string }) {
    const speech = useSpeech(url);
    if (!speech) {
        return null;
    }
    const { playing, loading, at, whole, speed } = speech;
    const place = Math.min(at, whole);

    return (
        <div
            role="group"
            data-speech
            aria-label={t('Reading aloud')}
            className="sticky bottom-3 z-10 flex items-center gap-1 pointer-coarse:@max-lg/chat:flex-wrap pointer-coarse:@max-lg/chat:justify-between rounded-2xl bg-popover p-1.5 text-muted-foreground shadow-float"
        >
            <IconButton
                label={t('Back :count seconds', { count: STEP })}
                className="pointer-coarse:size-11"
                onClick={() => player.skip(-STEP)}
            >
                <RotateCcwIcon />
            </IconButton>
            <IconButton
                label={playing ? t('Pause') : t('Play')}
                variant="default"
                className="rounded-full pointer-coarse:size-11"
                onClick={player.toggle}
            >
                {playing && loading && <LoaderCircleIcon className="animate-spin" />}
                {playing && !loading && <PauseIcon className="fill-current" />}
                {!playing && <PlayIcon className="translate-x-px fill-current" />}
            </IconButton>
            <IconButton
                label={t('Forward :count seconds', { count: STEP })}
                className="pointer-coarse:size-11"
                onClick={() => player.skip(STEP)}
            >
                <RotateCwIcon />
            </IconButton>
            <span className="w-10 shrink-0 text-end text-xs tabular-nums pointer-coarse:@max-lg/chat:order-first">
                {clockText(Math.floor(place))}
            </span>
            <input
                type="range"
                dir="ltr"
                min={0}
                max={whole || 1}
                step={0.1}
                value={place}
                aria-label={t('Place in the recording')}
                aria-valuetext={clockText(place)}
                className="slider mx-1 min-w-0 flex-1 pointer-coarse:@max-lg/chat:order-first pointer-coarse:@max-lg/chat:basis-[calc(100%-4rem)] pointer-coarse:h-11"
                style={{
                    backgroundImage: `linear-gradient(to right, var(--brand) ${(place / (whole || 1)) * 100}%, var(--input) 0)`,
                }}
                onChange={(event) => player.seek(event.target.valueAsNumber)}
            />
            <span className="w-10 shrink-0 text-xs tabular-nums max-sm:hidden pointer-coarse:@max-lg/chat:hidden">
                {whole > 0 && clockText(whole)}
            </span>
            <button
                type="button"
                aria-label={t('Speed :speed', { speed: num(speed, 2) })}
                className="h-7 min-w-11 rounded-lg px-1 text-[13px] font-medium tabular-nums hover:bg-accent hover:text-foreground pointer-coarse:h-11"
                onClick={player.faster}
            >
                {`${num(speed, 2)}×`}
            </button>
            <IconButton label={t('Close')} className="pointer-coarse:size-11" onClick={player.close}>
                <XIcon />
            </IconButton>
        </div>
    );
}
