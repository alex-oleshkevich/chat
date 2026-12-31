import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, RotateCcwIcon, Volume2Icon, XIcon } from 'lucide-react';
import { useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { t, tn } from '@/lib/i18n';
import { cn } from 'cn';

import { Head, Ring, Shell, useKept } from './parts';
import type { Cards } from './types';

function Bar({ share, label }: { share: number; label: string }) {
    return (
        <div
            role="progressbar"
            aria-label={label}
            aria-valuenow={Math.round(share * 100)}
            className="mx-5 h-1.5 overflow-hidden rounded-full bg-accent"
        >
            <div
                className="h-full rounded-full bg-brand transition-[width] duration-300"
                style={{ width: `${share * 100}%` }}
            />
        </div>
    );
}

export function Quiz({ title, questions }: Cards['quiz']) {
    const [answers, setAnswers] = useKept<number[]>([]);
    const [at, setAt] = useState(Math.min(answers.length, questions.length));
    const question = questions[at];
    const right = answers.filter((answer, index) => answer === questions[index].right).length;

    if (!question) {
        const share = right / questions.length;

        return (
            <Shell>
                <Head title={title} />
                <div className="flex flex-col items-center gap-4 px-5 pb-6 text-center">
                    <Ring size={148} parts={[{ share, color: 'var(--brand)' }]}>
                        <span className="text-3xl font-semibold tracking-tight tabular-nums">
                            {t(':number of :total', { number: right, total: questions.length })}
                        </span>
                    </Ring>
                    <p className="text-base font-medium">
                        {share === 1
                            ? t('Everything is right!')
                            : share >= 0.6
                              ? t('Good, a little is left')
                              : t('Worth going over once more')}
                    </p>
                    <Button
                        variant="secondary"
                        onClick={() => {
                            setAnswers([]);
                            setAt(0);
                        }}
                    >
                        <RotateCcwIcon />
                        {t('Again')}
                    </Button>
                </div>
            </Shell>
        );
    }

    const given = answers[at];
    const answered = given !== undefined;

    return (
        <Shell>
            <Head title={title}>
                <span className="text-muted-foreground tabular-nums">
                    {t(':number of :total', { number: at + 1, total: questions.length })}
                </span>
            </Head>
            <Bar share={answers.length / questions.length} label={t('Answered')} />
            <div className="px-5 pt-4 pb-5">
                <p className="text-base font-medium text-pretty">{question.question}</p>
                <div className="mt-3.5 flex flex-col gap-2">
                    {question.options.map((option, index) => {
                        const good = answered && index === question.right;
                        const bad = answered && index === given && !good;

                        return (
                            <button
                                key={index}
                                type="button"
                                disabled={answered}
                                className={cn(
                                    'flex min-h-11 items-center gap-3 rounded-xl px-4 py-2.5 text-start shadow-hairline transition-colors enabled:hover:bg-muted',
                                    good && 'bg-good-soft font-medium text-good',
                                    bad && 'bg-destructive-soft text-destructive',
                                    answered && !good && !bad && 'text-muted-foreground',
                                )}
                                onClick={() => setAnswers([...answers, index])}
                            >
                                <span className="flex-1">{option}</span>
                                {good && <CheckIcon className="size-4.5" aria-label={t('Right')} />}
                                {bad && <XIcon className="size-4.5" aria-label={t('Wrong')} />}
                            </button>
                        );
                    })}
                </div>
                {answered && (
                    <div aria-live="polite" className="mt-4 flex flex-wrap items-center justify-between gap-3">
                        <p className="min-w-0 flex-1 basis-60 text-muted-foreground">{question.why}</p>
                        <Button onClick={() => setAt(at + 1)}>
                            {at === questions.length - 1 ? t('The result') : t('Next')}
                        </Button>
                    </div>
                )}
            </div>
        </Shell>
    );
}

export function Flashcards({ title, cards }: Cards['flashcards']) {
    const all = cards.map((_, index) => index);
    const [queue, setQueue] = useKept<number[]>(all);
    const [open, setOpen] = useState(false);
    const card = cards[queue[0]];
    const known = cards.length - queue.length;

    function next(knows: boolean) {
        const [first, ...rest] = queue;
        setOpen(false);
        setQueue(knows ? rest : [...rest, first]);
    }

    return (
        <Shell>
            <Head title={title}>
                <span className="text-muted-foreground tabular-nums">
                    {t(':number of :total learned', { number: known, total: cards.length })}
                </span>
            </Head>
            <Bar share={known / cards.length} label={t('Learned')} />
            <div className="p-5">
                {card ? (
                    <>
                        <div className="perspective-[1200px]">
                            <button
                                key={queue[0]}
                                type="button"
                                className="flip grid h-44 w-full"
                                data-open={open}
                                onClick={() => setOpen(!open)}
                            >
                                {[card.front, card.back].map((text, side) => (
                                    <span
                                        key={side}
                                        aria-hidden={open !== (side === 1)}
                                        className={cn(
                                            'col-start-1 row-start-1 grid place-items-center overflow-auto rounded-xl px-6 py-4 text-balance',
                                            side === 0
                                                ? 'bg-muted text-2xl font-semibold tracking-tight'
                                                : 'bg-brand-soft text-lg',
                                        )}
                                    >
                                        {text}
                                    </span>
                                ))}
                            </button>
                        </div>
                        <div className="mt-4 grid grid-cols-2 gap-2">
                            {open ? (
                                <>
                                    <Button variant="secondary" onClick={() => next(false)}>
                                        <RotateCcwIcon />
                                        {t('Once more')}
                                    </Button>
                                    <Button onClick={() => next(true)}>
                                        <CheckIcon />
                                        {t('I know it')}
                                    </Button>
                                </>
                            ) : (
                                <Button variant="secondary" className="col-span-2" onClick={() => setOpen(true)}>
                                    {t('Turn over')}
                                </Button>
                            )}
                        </div>
                    </>
                ) : (
                    <div className="flex flex-col items-center gap-4 py-6 text-center">
                        <p className="text-xl font-semibold tracking-tight">{t('You know all of them')}</p>
                        <Button variant="secondary" onClick={() => setQueue(all)}>
                            <RotateCcwIcon />
                            {t('Again')}
                        </Button>
                    </div>
                )}
            </div>
        </Shell>
    );
}

function say(text: string, language: string) {
    speechSynthesis.cancel();
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = language;
    speech.rate = 0.9;
    speechSynthesis.speak(speech);
}

export function Word({ word, language, sound, kind, meanings }: Cards['word']) {
    return (
        <Shell>
            <div className="flex items-center gap-4 px-5 pt-5 pb-4">
                <Button
                    size="icon-lg"
                    className="rounded-full"
                    aria-label={t('Say it')}
                    onClick={() => say(word, language)}
                >
                    <Volume2Icon className="size-5" />
                </Button>
                <div className="min-w-0">
                    <h2 lang={language} className="text-2xl leading-tight font-semibold tracking-tight wrap-anywhere">
                        {word}
                    </h2>
                    <p className="text-muted-foreground">{[sound, kind].filter(Boolean).join(' · ')}</p>
                </div>
            </div>
            <ol className="divide-y border-t px-5">
                {meanings.map((meaning, index) => (
                    <li key={index} className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-x-2 py-3.5">
                        <span className="text-muted-foreground tabular-nums">{index + 1}</span>
                        <div>
                            <p className="text-[15px] font-medium">{meaning.meaning}</p>
                            {meaning.example && (
                                <div className="mt-1.5 flex items-start gap-1">
                                    <div className="min-w-0 flex-1">
                                        <p lang={language}>{meaning.example}</p>
                                        <p className="text-muted-foreground">{meaning.translation}</p>
                                    </div>
                                    <IconButton
                                        label={t('Say the example')}
                                        onClick={() => say(meaning.example, language)}
                                    >
                                        <Volume2Icon />
                                    </IconButton>
                                </div>
                            )}
                        </div>
                    </li>
                ))}
            </ol>
        </Shell>
    );
}

export function Guide({ title, steps }: Cards['guide']) {
    const [at, setAt] = useKept(0);
    const step = steps[at];

    return (
        <Shell>
            <Head title={title} note={tn(steps.length, ':count step', ':count steps')} />
            <div className="flex gap-1.5 px-5 [scrollbar-width:none] pointer-coarse:overflow-x-auto">
                {steps.map((one, index) => (
                    <button
                        key={index}
                        type="button"
                        aria-label={t('Step :number: :title', { number: index + 1, title: one.title })}
                        aria-current={index === at ? 'step' : undefined}
                        className="group/step h-6 min-w-0 flex-1 pointer-coarse:h-10 pointer-coarse:min-w-10"
                        onClick={() => setAt(index)}
                    >
                        <i
                            className={cn(
                                'block h-1.5 rounded-full transition-colors',
                                index <= at ? 'bg-brand' : 'bg-accent group-hover/step:bg-input',
                            )}
                        />
                    </button>
                ))}
            </div>
            <div aria-live="polite" className="flex min-h-32 gap-4 px-5 pt-3 pb-5">
                <span
                    aria-hidden
                    className="text-5xl leading-none font-semibold tracking-tighter text-brand tabular-nums"
                >
                    {at + 1}
                </span>
                <div className="min-w-0">
                    <h3 className="text-base font-semibold tracking-tight">{step.title}</h3>
                    <p className="mt-1 text-[15px] leading-relaxed whitespace-pre-line">{step.text}</p>
                </div>
            </div>
            <footer className="flex justify-between border-t px-5 py-3">
                <Button variant="ghost" disabled={at === 0} onClick={() => setAt(at - 1)}>
                    <ArrowLeftIcon className="rtl:rotate-180" />
                    {t('Back')}
                </Button>
                {at < steps.length - 1 ? (
                    <Button onClick={() => setAt(at + 1)}>
                        {t('Done, next')}
                        <ArrowRightIcon className="rtl:rotate-180" />
                    </Button>
                ) : (
                    <Button variant="secondary" onClick={() => setAt(0)}>
                        <RotateCcwIcon />
                        {t('From the start')}
                    </Button>
                )}
            </footer>
        </Shell>
    );
}
