import { useKeepAwake } from 'expo-keep-awake';
import { XIcon } from 'lucide-react-native';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Modal, Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';

import { toast } from '@/components/toast';
import { Button, Txt } from '@/components/ui';
import { reason } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { Ear, hush, readAloud } from '@/lib/voice';
import type { Message, Outgoing } from '@/types';

type Phase = 'listening' | 'writing' | 'thinking' | 'speaking';

interface TalkProps {
    chatUid?: string;
    /** The newest answer of the chat. */
    answer?: Message;
    answering?: boolean;
    /** The question was asked on another screen, so the talk begins with its answer. */
    goesOn?: boolean;
    onSay: (question: Outgoing) => Promise<boolean>;
    onStop?: () => unknown;
    onClose: () => void;
}

const until = async (ready: () => boolean, signal: AbortSignal) => {
    while (!ready()) {
        await new Promise((resolve) => setTimeout(resolve, 80));
        if (signal.aborted) {
            throw new Error('stopped');
        }
    }
};

/** A conversation by voice: it listens, answers aloud and listens again until the person ends it. */
export function Talk({ chatUid, answer, answering = false, goesOn = false, onSay, onStop, onClose }: TalkProps) {
    useKeepAwake();
    const colors = useColors();
    const [phase, setPhase] = useState<Phase>(goesOn ? 'thinking' : 'listening');
    const [heard, setHeard] = useState('');
    const ear = useRef<Ear>(undefined);
    const loud = useSharedValue(0);
    const latest = useRef({ answer, answering });
    useEffect(() => {
        latest.current = { answer, answering };
    });

    const say = useEffectEvent(onSay);
    const close = useEffectEvent(onClose);
    const interrupt = () => {
        hush();
        if (latest.current.answering) {
            onStop?.();
        }
    };

    const speak = useEffectEvent(async (id: number, signal: AbortSignal) => {
        try {
            await readAloud(`/chats/${chatUid}/messages/${id}/voice`, () => setPhase('speaking'));
        } catch (error) {
            // An answer without words, such as a picture alone, has nothing to be read.
            if (latest.current.answer?.content) {
                throw error;
            }
        }
        if (signal.aborted) {
            throw new Error('stopped');
        }
    });

    const talk = useEffectEvent(async (signal: AbortSignal) => {
        const open = (ear.current = await Ear.open());
        let id = goesOn ? answer?.id : undefined;
        if (goesOn && id === undefined) {
            await until(() => latest.current.answer !== undefined, signal);
            id = latest.current.answer?.id;
        }
        for (;;) {
            if (id !== undefined) {
                await speak(id, signal);
            }
            await until(() => !latest.current.answering, signal);
            setPhase('listening');
            const words = await open.hear(signal, () => setPhase('writing'));
            if (words === undefined) {
                return toast(t('Nobody spoke, so the conversation has ended.'));
            }
            setHeard(words);
            setPhase('thinking');
            const before = latest.current.answer?.id;
            if (!(await say({ text: words, files: [], aloud: true })) || !chatUid) {
                return;
            }
            await until(() => latest.current.answer?.id !== before, signal);
            id = latest.current.answer?.id;
        }
    });

    useEffect(() => {
        const abort = new AbortController();
        talk(abort.signal).then(
            () => !abort.signal.aborted && close(),
            (error: unknown) => {
                if (!abort.signal.aborted) {
                    toast(reason(error));
                    close();
                }
            },
        );

        return () => {
            abort.abort();
            ear.current?.close();
        };
    }, []);

    useEffect(() => {
        const timer = setInterval(() => {
            const level = phase === 'listening' ? Math.min(1, (ear.current?.level ?? 0) * 4) : 0;
            loud.set(withTiming(level, { duration: 90 }));
        }, 90);

        return () => clearInterval(timer);
    }, [phase, loud]);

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
    const orb = useAnimatedStyle(() => ({ transform: [{ scale: withSpring(1 + loud.get() * 0.35) }] }));

    return (
        <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
            <SafeAreaView style={{ flex: 1, alignItems: 'center', padding: 24, backgroundColor: colors.background }}>
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 44, maxWidth: 520 }}>
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={words}
                        disabled={phase !== 'speaking' && phase !== 'thinking'}
                        onPress={interrupt}
                    >
                        <Animated.View
                            style={[
                                {
                                    width: 176,
                                    height: 176,
                                    borderRadius: 88,
                                    backgroundColor: phase === 'speaking' ? colors.brand : colors.brandMid,
                                    opacity: phase === 'writing' || phase === 'thinking' ? 0.55 : 1,
                                },
                                orb,
                            ]}
                        />
                    </Pressable>
                    <View accessibilityLiveRegion="polite" style={{ alignItems: 'center', gap: 10, minHeight: 110 }}>
                        <Txt size="title" weight="bold">
                            {words}
                        </Txt>
                        <Txt tone="muted" numberOfLines={3} style={{ textAlign: 'center' }}>
                            {heard}
                        </Txt>
                    </View>
                </View>
                <Button kind="plain" icon={XIcon} onPress={onClose}>
                    {t('End the conversation')}
                </Button>
            </SafeAreaView>
        </Modal>
    );
}
