import { usePage } from '@inertiajs/react';
import { LoaderCircleIcon, MicIcon, SquareIcon, Volume2Icon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { reason } from '@/lib/http';
import { t } from '@/lib/i18n';
import { hush, readAloud, record, type Recording } from '@/lib/voice';
import { cn } from 'cn';

type Phase = 'idle' | 'busy' | 'on';

function Face({ phase, idle: Idle }: { phase: Phase; idle: typeof MicIcon }) {
    if (phase === 'busy') {
        return <LoaderCircleIcon className="animate-spin" />;
    }

    return phase === 'on' ? <SquareIcon className="size-3! fill-current" /> : <Idle />;
}

export function DictateButton({ onWords }: { onWords: (words: string) => void }) {
    const { voice } = usePage().props;
    const [phase, setPhase] = useState<Phase>('idle');
    const recording = useRef<Recording>(undefined);

    useEffect(() => () => recording.current?.drop(), []);

    if (!voice?.hears) {
        return null;
    }

    const handle = {
        begin: async () => {
            setPhase('busy');
            try {
                recording.current = await record(() => void handle.finish());
                setPhase('on');
            } catch (error) {
                toast.error(reason(error));
                setPhase('idle');
            }
        },
        finish: async () => {
            setPhase('busy');
            try {
                const words = await recording.current?.finish();
                if (words) {
                    onWords(words);
                } else {
                    toast(t('Nothing was heard.'));
                }
            } catch (error) {
                toast.error(reason(error));
            }
            recording.current = undefined;
            setPhase('idle');
        },
    };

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
            <Face phase={phase} idle={MicIcon} />
        </IconButton>
    );
}

export function ReadAloudButton({ url }: { url: string }) {
    const { voice } = usePage().props;
    const [phase, setPhase] = useState<Phase>('idle');
    const sounding = useRef(false);

    useEffect(
        () => () => {
            if (sounding.current) {
                hush();
            }
        },
        [],
    );

    if (!voice?.speaks) {
        return null;
    }

    async function read() {
        setPhase('busy');
        sounding.current = true;
        try {
            await readAloud(url, () => setPhase('on'));
        } catch (error) {
            toast.error(reason(error));
        }
        sounding.current = false;
        setPhase('idle');
    }

    return (
        <IconButton label={phase === 'idle' ? t('Read aloud') : t('Stop')} onClick={phase === 'idle' ? read : hush}>
            <Face phase={phase} idle={Volume2Icon} />
        </IconButton>
    );
}
