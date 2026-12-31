import { XIcon } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { reason } from '@/lib/http';
import { t } from '@/lib/i18n';
import { player } from '@/lib/player';
import { Conversation, hush, readAloud } from '@/lib/voice';
import type { Message, Outgoing } from '@/types';
import { cn } from 'cn';

type Phase = 'listening' | 'writing' | 'thinking' | 'speaking';

// It outlives a page: the first words make a chat, and the conversation goes on there.
let conversation: Conversation | undefined;

export const isTalking = () => conversation !== undefined;

export async function beginTalk() {
    player.close();
    try {
        conversation ??= await Conversation.open();

        return true;
    } catch (error) {
        toast.error(reason(error));

        return false;
    }
}

interface TalkProps {
    chatUid?: string;
    /** The newest answer of the chat. */
    answer?: Message;
    answering?: boolean;
    /** The question was asked on another page, so the talk begins with its answer. */
    goesOn?: boolean;
    onSay: (question: Outgoing) => Promise<boolean>;
    onStop?: () => unknown;
    onClose: () => void;
}

const until = async (ready: () => boolean, signal: AbortSignal) => {
    while (!ready()) {
        await new Promise((resolve) => setTimeout(resolve, 60));
        signal.throwIfAborted();
    }
};

/** A conversation by voice: it listens, answers aloud and listens again until the person ends it. */
export function Talk({ chatUid, answer, answering = false, goesOn = false, onSay, onStop, onClose }: TalkProps) {
    const [phase, setPhase] = useState<Phase>(goesOn ? 'thinking' : 'listening');
    const [heard, setHeard] = useState('');
    const orb = useRef<HTMLButtonElement>(null);
    const latest = useRef({ answer, answering });
    useEffect(() => {
        latest.current = { answer, answering };
    });

    const say = useEffectEvent(onSay);
    const interrupt = () => {
        hush();
        if (latest.current.answering) {
            onStop?.();
        }
    };
    const stop = useEffectEvent(interrupt);
    const close = useEffectEvent(() => {
        conversation?.close();
        conversation = undefined;
        onClose();
    });

    const speak = useEffectEvent(async (talk: Conversation, id: number, signal: AbortSignal) => {
        const turn = new AbortController();
        const both = AbortSignal.any([signal, turn.signal]);
        void talk.interrupted(both).then(
            () => stop(),
            () => undefined,
        );
        try {
            await readAloud(`/c/${chatUid}/messages/${id}/voice`, () => setPhase('speaking'), talk.player);
        } catch (error) {
            // An answer without words, such as a picture alone, has nothing to be read.
            if (latest.current.answer?.content) {
                throw error;
            }
        } finally {
            turn.abort();
        }
        signal.throwIfAborted();
    });

    const talk = useEffectEvent(async (signal: AbortSignal) => {
        const open = conversation;
        if (!open) {
            return;
        }
        let id = goesOn ? answer?.id : undefined;
        for (;;) {
            if (id !== undefined) {
                await speak(open, id, signal);
            }
            await until(() => !latest.current.answering, signal);
            setPhase('listening');
            const words = await open.hear(signal, () => setPhase('writing'));
            if (words === undefined) {
                toast(t('Nobody spoke, so the conversation has ended.'));

                return;
            }
            setHeard(words);
            setPhase('thinking');
            const before = latest.current.answer?.id;
            if (!(await say({ text: words, files: [], aloud: true, callsAi: true }))) {
                return;
            }
            await until(() => latest.current.answer?.id !== before, signal);
            id = latest.current.answer?.id;
        }
    });

    useEffect(() => {
        const abort = new AbortController();
        talk(abort.signal).then(
            () => close(),
            (error: unknown) => {
                if (!abort.signal.aborted) {
                    toast.error(reason(error));
                    close();
                }
            },
        );

        return () => {
            abort.abort();
            hush();
        };
    }, []);

    useEffect(() => {
        let frame = 0;
        const draw = () => {
            const level = phase === 'listening' ? (conversation?.level() ?? 0) : 0;
            orb.current?.style.setProperty('--loud', String(Math.min(1, level * 9)));
            frame = requestAnimationFrame(draw);
        };
        draw();

        return () => cancelAnimationFrame(frame);
    }, [phase]);

    const asks = answer?.steps.some((step) => step.status === 'asking') ?? false;
    useEffect(() => {
        if (asks) {
            toast(t('It needs your yes in the chat.'));
            close();
        }
    }, [asks]);

    const words = {
        listening: t('Listening'),
        writing: t('One moment'),
        thinking: t('Thinking'),
        speaking: t('Tap to interrupt'),
    }[phase];

    return (
        <Dialog open onOpenChange={(open) => !open && close()}>
            <DialogContent
                showCloseButton={false}
                className="top-0 left-0 flex h-dvh max-h-none w-screen max-w-none translate-0 flex-col items-center gap-0 rounded-none bg-background px-[max(1.5rem,env(safe-area-inset-left),env(safe-area-inset-right))] pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:max-w-none low:pt-3 low:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
            >
                <DialogTitle className="sr-only">{t('Conversation by voice')}</DialogTitle>
                <div className="flex min-h-0 w-full max-w-xl flex-1 flex-col items-center justify-center gap-12 low:gap-3">
                    <button
                        ref={orb}
                        type="button"
                        aria-label={words}
                        disabled={phase !== 'speaking' && phase !== 'thinking'}
                        className={cn(
                            'talk-orb size-44 rounded-full pointer-coarse:shrink-0 pointer-coarse:size-[clamp(5rem,100dvh-15.5rem,11rem)]',
                            phase === 'writing' && 'opacity-60',
                            (phase === 'thinking' || phase === 'speaking') && 'talk-orb-busy',
                        )}
                        onClick={interrupt}
                    />
                    <div
                        className="flex min-h-24 flex-col items-center gap-3 text-center low:min-h-0"
                        aria-live="polite"
                    >
                        <p className="text-xl font-semibold tracking-tight">{words}</p>
                        {heard && <p className="line-clamp-3 text-muted-foreground low:line-clamp-1">{heard}</p>}
                    </div>
                </div>
                <Button variant="outline" size="lg" className="rounded-full" onClick={() => close()}>
                    <XIcon />
                    {t('End the conversation')}
                </Button>
            </DialogContent>
        </Dialog>
    );
}
