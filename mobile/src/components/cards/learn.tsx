import * as Speech from 'expo-speech';
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, RotateCcwIcon, Volume2Icon, XIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';

import type { Cards } from '@/components/cards/types';
import { Button, IconButton, Txt } from '@/components/ui';
import { t, tn } from '@/lib/i18n';
import { useColors } from '@/lib/theme';

import { Big, Head, List, Num, Part, Progress, Ring, Shell, useCardState } from './parts';

export function Quiz({ title, questions }: Cards['quiz']) {
    const colors = useColors();
    const [answers, setAnswers] = useCardState<number[]>([]);
    const [at, setAt] = useState(Math.min(answers.length, questions.length));
    const question = questions[at];
    const right = answers.filter((answer, index) => answer === questions[index].right).length;

    if (!question) {
        const share = right / questions.length;

        return (
            <Shell>
                <Head title={title} />
                <View style={{ alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingBottom: 22 }}>
                    <Ring size={148} parts={[{ share, color: colors.brand }]}>
                        <Big size={26}>{t(':number of :total', { number: right, total: questions.length })}</Big>
                    </Ring>
                    <Txt weight="medium">
                        {share === 1
                            ? t('Everything is right!')
                            : share >= 0.6
                              ? t('Good, a little is left')
                              : t('Worth going over once more')}
                    </Txt>
                    <Button
                        small
                        kind="plain"
                        icon={RotateCcwIcon}
                        onPress={() => {
                            setAnswers([]);
                            setAt(0);
                        }}
                    >
                        {t('Again')}
                    </Button>
                </View>
            </Shell>
        );
    }

    const given = answers[at];
    const answered = given !== undefined;

    return (
        <Shell>
            <Head title={title}>
                <Num size="small" tone="muted">
                    {t(':number of :total', { number: at + 1, total: questions.length })}
                </Num>
            </Head>
            <Progress share={answers.length / questions.length} label={t('Answered')} />
            <View style={{ padding: 18, gap: 9 }}>
                <Txt weight="medium" style={{ marginBottom: 4 }}>
                    {question.question}
                </Txt>
                {question.options.map((option, index) => {
                    const good = answered && index === question.right;
                    const bad = answered && index === given && !good;
                    const tone = good ? 'good' : bad ? 'bad' : answered ? 'muted' : 'text';

                    return (
                        <Pressable
                            key={index}
                            accessibilityRole="button"
                            disabled={answered}
                            style={({ pressed }) => [
                                styles.option,
                                { borderColor: colors.line },
                                pressed && { backgroundColor: colors.fill },
                                good && { backgroundColor: colors.goodSoft },
                                bad && { backgroundColor: colors.badSoft },
                            ]}
                            onPress={() => setAnswers([...answers, index])}
                        >
                            <Txt tone={tone} weight={good ? 'medium' : 'normal'} style={{ flex: 1 }}>
                                {option}
                            </Txt>
                            {good && <CheckIcon size={18} color={colors.good} accessibilityLabel={t('Right')} />}
                            {bad && <XIcon size={18} color={colors.bad} accessibilityLabel={t('Wrong')} />}
                        </Pressable>
                    );
                })}
                {answered && (
                    <View accessibilityLiveRegion="polite" style={{ gap: 12, marginTop: 6 }}>
                        <Txt tone="muted">{question.why}</Txt>
                        <Button style={{ alignSelf: 'flex-end' }} onPress={() => setAt(at + 1)}>
                            {at === questions.length - 1 ? t('The result') : t('Next')}
                        </Button>
                    </View>
                )}
            </View>
        </Shell>
    );
}

function Flip({ front, back, open, onPress }: { front: string; back: string; open: boolean; onPress: () => void }) {
    const colors = useColors();
    const still = useReducedMotion();
    const turn = useSharedValue(open ? 180 : 0);
    const [before, setBefore] = useState(open);
    if (before !== open) {
        setBefore(open);
    }

    function press() {
        turn.set(withTiming(open ? 0 : 180, { duration: still ? 0 : 320 }));
        onPress();
    }

    const frontStyle = useAnimatedStyle(() => ({
        transform: [{ perspective: 1200 }, { rotateY: `${turn.get()}deg` }],
    }));
    const backStyle = useAnimatedStyle(() => ({
        transform: [{ perspective: 1200 }, { rotateY: `${turn.get() + 180}deg` }],
    }));

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={open ? back : front}
            style={{ height: 176 }}
            onPress={press}
        >
            <Animated.View style={[styles.side, { backgroundColor: colors.fill }, frontStyle]}>
                <Big size={22} style={{ textAlign: 'center' }}>
                    {front}
                </Big>
            </Animated.View>
            <Animated.View style={[styles.side, { backgroundColor: colors.brandSoft }, backStyle]}>
                <Txt style={{ textAlign: 'center' }}>{back}</Txt>
            </Animated.View>
        </Pressable>
    );
}

export function Flashcards({ title, cards }: Cards['flashcards']) {
    const all = cards.map((_, index) => index);
    const [queue, setQueue] = useCardState<number[]>(all);
    const [open, setOpen] = useState(false);
    const [turns, setTurns] = useState(0);
    const card = cards[queue[0]];
    const known = cards.length - queue.length;

    function next(knows: boolean) {
        const [first, ...rest] = queue;
        setOpen(false);
        setTurns(turns + 1);
        setQueue(knows ? rest : [...rest, first]);
    }

    return (
        <Shell>
            <Head title={title}>
                <Num size="small" tone="muted">
                    {t(':number of :total learned', { number: known, total: cards.length })}
                </Num>
            </Head>
            <Progress share={known / cards.length} label={t('Learned')} />
            <View style={{ padding: 18, gap: 14 }}>
                {card ? (
                    <>
                        <Flip key={turns} {...card} open={open} onPress={() => setOpen(!open)} />
                        {open ? (
                            <View style={{ flexDirection: 'row', gap: 8 }}>
                                <Button
                                    kind="plain"
                                    icon={RotateCcwIcon}
                                    style={{ flex: 1 }}
                                    onPress={() => next(false)}
                                >
                                    {t('Once more')}
                                </Button>
                                <Button icon={CheckIcon} style={{ flex: 1 }} onPress={() => next(true)}>
                                    {t('I know it')}
                                </Button>
                            </View>
                        ) : (
                            <Txt size="small" tone="muted" style={{ textAlign: 'center' }}>
                                {t('Turn over')}
                            </Txt>
                        )}
                    </>
                ) : (
                    <View style={{ alignItems: 'center', gap: 14, paddingVertical: 20 }}>
                        <Txt size="title" weight="bold">
                            {t('You know all of them')}
                        </Txt>
                        <Button small kind="plain" icon={RotateCcwIcon} onPress={() => setQueue(all)}>
                            {t('Again')}
                        </Button>
                    </View>
                )}
            </View>
        </Shell>
    );
}

function say(text: string, language: string) {
    void Speech.stop();
    Speech.speak(text, { language, rate: 0.9 });
}

export function Word({ word, language, sound, kind, meanings }: Cards['word']) {
    const colors = useColors();

    return (
        <Shell>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 }}>
                <IconButton
                    icon={Volume2Icon}
                    tone="onPrimary"
                    label={t('Say it')}
                    style={{ backgroundColor: colors.primary }}
                    onPress={() => say(word, language)}
                />
                <View style={{ flex: 1 }}>
                    <Big size={24} accessibilityRole="header">
                        {word}
                    </Big>
                    <Txt tone="muted">{[sound, kind].filter(Boolean).join(' · ')}</Txt>
                </View>
            </View>
            <List items={meanings}>
                {(meaning, index) => (
                    <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 12 }}>
                        <Num tone="muted" style={{ width: 20 }}>
                            {index + 1}
                        </Num>
                        <View style={{ flex: 1, gap: 5 }}>
                            <Txt weight="medium">{meaning.meaning}</Txt>
                            {meaning.example !== '' && (
                                <View style={{ flexDirection: 'row', gap: 4 }}>
                                    <View style={{ flex: 1 }}>
                                        <Txt>{meaning.example}</Txt>
                                        <Txt tone="muted">{meaning.translation}</Txt>
                                    </View>
                                    <IconButton
                                        small
                                        icon={Volume2Icon}
                                        label={t('Say the example')}
                                        onPress={() => say(meaning.example, language)}
                                    />
                                </View>
                            )}
                        </View>
                    </View>
                )}
            </List>
        </Shell>
    );
}

export function Guide({ title, steps }: Cards['guide']) {
    const colors = useColors();
    const [at, setAt] = useCardState(0);
    const step = steps[at];

    return (
        <Shell>
            <Head title={title} note={tn(steps.length, ':count step', ':count steps')} />
            <View style={{ flexDirection: 'row', gap: 6, paddingHorizontal: 18 }}>
                {steps.map((one, index) => (
                    <Pressable
                        key={index}
                        accessibilityRole="button"
                        accessibilityLabel={t('Step :number: :title', { number: index + 1, title: one.title })}
                        accessibilityState={{ selected: index === at }}
                        style={{ flex: 1, height: 32 }}
                        onPress={() => setAt(index)}
                    >
                        <View
                            style={{
                                height: 6,
                                borderRadius: 3,
                                backgroundColor: index <= at ? colors.brand : colors.fill,
                            }}
                        />
                    </Pressable>
                ))}
            </View>
            <View
                accessibilityLiveRegion="polite"
                style={{ minHeight: 120, flexDirection: 'row', gap: 14, paddingHorizontal: 18, paddingBottom: 18 }}
            >
                <Big size={44} tone="brand">
                    {at + 1}
                </Big>
                <View style={{ flex: 1, gap: 4, paddingTop: 6 }}>
                    <Txt weight="bold">{step.title}</Txt>
                    <Txt>{step.text}</Txt>
                </View>
            </View>
            <Part line style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Button small kind="plain" icon={ArrowLeftIcon} disabled={at === 0} onPress={() => setAt(at - 1)}>
                    {t('Back')}
                </Button>
                {at < steps.length - 1 ? (
                    <Button small icon={ArrowRightIcon} onPress={() => setAt(at + 1)}>
                        {t('Done, next')}
                    </Button>
                ) : (
                    <Button small kind="plain" icon={RotateCcwIcon} onPress={() => setAt(0)}>
                        {t('From the start')}
                    </Button>
                )}
            </Part>
        </Shell>
    );
}

const styles = StyleSheet.create({
    option: {
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 15,
        paddingVertical: 11,
        borderRadius: 14,
        borderWidth: 1,
    },
    side: {
        ...StyleSheet.absoluteFill,
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        borderRadius: 16,
        backfaceVisibility: 'hidden',
    },
});
