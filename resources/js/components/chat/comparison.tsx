import { CheckIcon, ColumnsIcon, SquareIcon } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { Answer, type MessageViewProps } from '@/components/chat/message-view';
import { IconButton } from '@/components/icon-button';
import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { useMessageScroller } from '@/components/ui/message-scroller';
import { Spinner } from '@/components/ui/spinner';
import { send } from '@/lib/http';
import { t, tn } from '@/lib/i18n';
import { report } from '@/lib/plan';
import type { Differences, Message } from '@/types';
import { cn } from 'cn';

interface ComparisonProps extends Omit<MessageViewProps, 'message' | 'thinking'> {
    /** In the order the models were chosen. */
    answers: Message[];
    /** The answer the chat goes on with. */
    picked: Message;
    thinking: ReadonlySet<number>;
    /** Nothing was said after these answers yet. */
    last: boolean;
    /** The message a search led to. */
    wanted: number | null;
    onStop: (id: number) => void;
    onPick: (answer: Message) => void;
}

/** Several answers to one question: side by side, or one at a time where there is little room. */
export function Comparison(props: ComparisonProps) {
    const { answers, picked, thinking, last, wanted, onStop, onPick, ...view } = props;
    const { busy, reader } = view;
    const found = answers.some((answer) => answer.id === wanted && answer.id !== picked.id) ? wanted : null;
    const settled = !last || picked.comparison?.decided === true;
    const [opened, setOpened] = useState<boolean | undefined>(found === null ? undefined : true);
    const [current, setCurrent] = useState(found ?? picked.id);
    const [quote, setQuote] = useState<{ id: number; text: string }>();
    const box = useRef<HTMLDivElement>(null);
    const { scrollToMessage } = useMessageScroller();
    // While the chat keeps to its end by itself, any other scrolling is undone.
    const letGo = useEffectEvent(() => scrollToMessage(String(picked.id), { align: 'start', behavior: 'instant' }));
    const ready = answers.filter(
        ({ status, content }) => ['done', 'truncated'].includes(status) && content.trim() !== '',
    );
    const { shown, differences, show } = useDifferences(view.chatUid, picked.comparison!.id, ready);
    const tab = answers.find((answer) => answer.id === current) ?? picked;
    const others = answers.length - 1;

    useEffect(() => {
        const answer = quote && box.current?.querySelector(`[data-answer="${quote.id}"]`);
        if (!answer) {
            return;
        }
        letGo();

        return mark(answer, quote.text);
    }, [quote]);

    // The list is read from its beginning.
    const listed = shown && differences !== undefined;
    useEffect(() => {
        if (listed) {
            letGo();
            box.current?.scrollIntoView({ block: 'start' });
        }
    }, [listed]);

    if (!(opened ?? !settled)) {
        return (
            <div className="flex flex-col items-start gap-1">
                <div className="w-full">
                    <Answer {...view} message={picked} thinking={false} />
                </div>
                <Button variant="outline" size="sm" className="pointer-coarse:h-11" onClick={() => setOpened(true)}>
                    <ColumnsIcon />
                    {tn(others, ':count more answer', ':count more answers')}
                </Button>
            </div>
        );
    }

    const pick = (answer: Message) => {
        setOpened(undefined);
        setCurrent(answer.id);
        onPick(answer);
    };
    const openQuote = (id: number, text: string) => {
        void show(false);
        setCurrent(id);
        setQuote({ id, text });
    };
    const isChosen = (answer: Message) => answer.id === picked.id && answer.content !== '';
    const action = (answer: Message) => {
        if (isChosen(answer) && answer.status !== 'streaming') {
            return <Chosen />;
        }
        if (reader) {
            return null;
        }
        if (answer.status === 'streaming') {
            return (
                <IconButton label={t('Stop')} className="pointer-coarse:size-11" onClick={() => onStop(answer.id)}>
                    <SquareIcon className="size-3! fill-current" />
                </IconButton>
            );
        }

        return (
            !busy &&
            answer.content !== '' && (
                <Button variant="outline" size="sm" className="pointer-coarse:h-11" onClick={() => pick(answer)}>
                    {t('Choose')}
                </Button>
            )
        );
    };

    return (
        // The row is wider than the column of the chat it stands in.
        <div
            ref={box}
            className="@container/row relative scroll-mt-4 left-1/2 w-[min(1120px,100cqw-2rem)] -translate-x-1/2 md:w-[min(1120px,100cqw-3rem)]"
        >
            {!reader && !busy && ready.length > 1 && (
                <div className="mb-4 flex justify-center text-sm">
                    <Segments
                        label={t('View')}
                        value={shown ? 'differences' : 'answers'}
                        options={{ answers: t('Answers'), differences: t('Differences') }}
                        onChange={(value) => void show(value === 'differences')}
                    />
                </div>
            )}
            {shown ? (
                <Differing answers={ready} differences={differences} onOpen={openQuote} />
            ) : (
                <>
                    <div role="tablist" className="sticky top-0 z-10 mb-3 flex border-b bg-background @3xl/row:hidden">
                        {answers.map((answer) => (
                            <button
                                key={answer.id}
                                type="button"
                                role="tab"
                                aria-selected={answer === tab}
                                className={cn(
                                    '-mb-px flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 border-b-2 border-transparent px-1 text-muted-foreground',
                                    answer === tab && 'border-brand font-semibold text-foreground',
                                )}
                                onClick={() => setCurrent(answer.id)}
                            >
                                <span className="truncate">{answer.model_name}</span>
                                {answer.status === 'streaming' ? (
                                    <Spinner className="size-3.5 shrink-0" />
                                ) : (
                                    isChosen(answer) && <Chosen />
                                )}
                            </button>
                        ))}
                    </div>
                    <div className="@3xl/row:grid @3xl/row:auto-cols-fr @3xl/row:grid-flow-col @3xl/row:divide-x @3xl/row:rounded-2xl @3xl/row:shadow-hairline">
                        {answers.map((answer) => (
                            <article
                                key={answer.id}
                                data-answer={answer.id}
                                aria-label={answer.model_name ?? undefined}
                                className={cn(
                                    'min-w-0 flex-col gap-2 @3xl/row:flex @3xl/row:px-5 @3xl/row:pt-1 @3xl/row:pb-3',
                                    answer === tab ? 'flex' : 'hidden',
                                )}
                            >
                                <header className="sticky top-0 z-10 hidden h-12 items-center bg-background justify-between gap-2 @3xl/row:flex">
                                    <h2 className="truncate font-semibold">{answer.model_name}</h2>
                                    {action(answer)}
                                </header>
                                <Answer {...view} beside message={answer} thinking={thinking.has(answer.id)} />
                                {(answer.id !== picked.id || answer.status === 'streaming') && (
                                    <footer className="flex justify-end @3xl/row:hidden">{action(answer)}</footer>
                                )}
                            </article>
                        ))}
                    </div>
                </>
            )}
            {settled && (
                <Button
                    variant="outline"
                    size="sm"
                    className="mt-3 pointer-coarse:h-11"
                    onClick={() => setOpened(false)}
                >
                    {t('Show one answer')}
                </Button>
            )}
        </div>
    );
}

function Chosen() {
    return <CheckIcon role="img" aria-label={t('Chosen')} className="size-4 shrink-0 text-brand" />;
}

function useDifferences(chatUid: string, id: number, ready: Message[]) {
    // An answer asked for again makes the old findings wrong, so the answers are shown instead of them.
    const ids = ready.map((answer) => answer.id).join();
    const [shownFor, setShownFor] = useState<string>();
    const [differences, setDifferences] = useState<Differences>();
    const known = differences?.answers.join() === ids ? differences : undefined;

    async function show(next: boolean) {
        setShownFor(next ? ids : undefined);
        if (!next || known) {
            return;
        }
        try {
            setDifferences(await send<Differences>('POST', `/c/${chatUid}/comparisons/${id}/differences`));
        } catch (error) {
            setShownFor(undefined);
            report(error);
        }
    }

    return { shown: shownFor === ids, differences: known, show };
}

interface DifferingProps {
    answers: Message[];
    differences?: Differences;
    onOpen: (answerId: number, quote: string) => void;
}

function Differing({ answers, differences, onOpen }: DifferingProps) {
    if (!differences) {
        return (
            <p role="status" className="flex h-24 items-center justify-center">
                <Spinner />
                <span className="sr-only">{t('Looking for the differences')}</span>
            </p>
        );
    }
    if (differences.rows.length === 0) {
        return <p className="py-8 text-center text-muted-foreground">{t('The answers agree.')}</p>;
    }

    return (
        <table className="mx-auto block w-full text-[15px] @3xl/row:table @3xl/row:table-fixed">
            <thead className="hidden @3xl/row:table-header-group">
                <tr className="border-b">
                    <td className="w-[19%]" />
                    {answers.map((answer) => (
                        <th key={answer.id} scope="col" className="truncate px-3 py-2 text-start font-semibold">
                            {answer.model_name}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody className="block @3xl/row:table-row-group">
                {differences.rows.map(({ about, said, odd }) => (
                    <tr key={about} className="block border-b py-2.5 last:border-0 @3xl/row:table-row">
                        <th
                            scope="row"
                            className="block text-start font-semibold @3xl/row:table-cell @3xl/row:font-normal @3xl/row:text-muted-foreground"
                        >
                            {about}
                        </th>
                        {said.map(({ words, quote }, index) => (
                            <td
                                key={index}
                                className="flex items-baseline gap-2 py-0.5 @3xl/row:table-cell @3xl/row:py-1.5"
                            >
                                <span className="w-24 shrink-0 truncate text-[13px] text-muted-foreground @3xl/row:hidden">
                                    {answers[index].model_name}
                                </span>
                                <button
                                    type="button"
                                    disabled={quote === ''}
                                    className={cn(
                                        'rounded-lg px-3 py-1.5 text-start enabled:hover:bg-accent pointer-coarse:min-h-11 pointer-coarse:min-w-10',
                                        index + 1 === odd && 'bg-mark font-medium enabled:hover:bg-mark',
                                    )}
                                    onClick={() => onOpen(answers[index].id, quote)}
                                >
                                    {words || '—'}
                                </button>
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

const HIGHLIGHT = 'quote';

/** Shows where the answer says these words. The text on the page has no marks of Markdown and other spaces. */
function mark(answer: Element, quote: string) {
    const letters = (text: string) => text.replace(/[\s*_`#]/g, '').toLowerCase();
    const places: [Text, number][] = [];
    let all = '';
    const walker = document.createTreeWalker(answer, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
        const node = walker.currentNode as Text;
        for (let at = 0; at < node.data.length; at++) {
            const letter = letters(node.data[at]);
            for (const _ of letter) {
                places.push([node, at]);
            }
            all += letter;
        }
    }
    const wanted = letters(quote);
    const start = wanted ? all.indexOf(wanted) : -1;
    if (start < 0) {
        return undefined;
    }

    const range = document.createRange();
    range.setStart(...places[start]);
    const [node, at] = places[start + wanted.length - 1];
    range.setEnd(node, at + 1);
    range.startContainer.parentElement?.scrollIntoView({ block: 'center' });
    CSS.highlights?.set(HIGHLIGHT, new Highlight(range));

    return () => void CSS.highlights?.delete(HIGHLIGHT);
}
