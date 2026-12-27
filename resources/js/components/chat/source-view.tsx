import { ChevronLeftIcon, ChevronRightIcon, GlobeIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import type { Message } from '@/types';

interface Source {
    url: string;
    title: string;
    text: string;
    read_at: number;
}

interface SourceViewProps {
    chatUid: string;
    message: Message;
    number: number;
    /** The words of the answer that rest on this source. */
    sentence: string;
    onNumber: (number: number) => void;
    onClose: () => void;
}

const wordsOf = (text: string) => new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu));

/** The paragraph that shares the most words with the sentence. */
function closest(paragraphs: string[], sentence: string) {
    const wanted = wordsOf(sentence);
    let best = { index: -1, score: 1 };
    paragraphs.forEach((paragraph, index) => {
        const score = [...wordsOf(paragraph)].filter((word) => wanted.has(word)).length;
        if (score > best.score) {
            best = { index, score };
        }
    });

    return best.index;
}

export function SourceView({ chatUid, message, number, sentence, onNumber, onClose }: SourceViewProps) {
    const url = `/c/${chatUid}/messages/${message.id}/sources/${number}`;
    const [loaded, setLoaded] = useState<{ url: string; source?: Source; problem?: string }>();
    const mark = useRef<HTMLElement>(null);
    const position = message.sources.findIndex((source) => source.number === number);

    useEffect(() => {
        const abort = new AbortController();
        send<Source>('GET', url, undefined, abort.signal).then(
            (source) => setLoaded({ url, source }),
            (error: unknown) => !abort.signal.aborted && setLoaded({ url, problem: reason(error) }),
        );

        return () => abort.abort();
    }, [url]);

    // Newer browsers return a promise from scrollIntoView, and React would call it as a cleanup.
    useEffect(() => {
        mark.current?.scrollIntoView({ block: 'center' });
    }, [loaded]);

    const source = loaded?.url === url ? loaded.source : undefined;
    const problem = loaded?.url === url ? loaded.problem : undefined;
    const paragraphs = source?.text.split(/\n+/).filter((paragraph) => paragraph.trim() !== '') ?? [];
    const best = closest(paragraphs, sentence);

    return (
        <section aria-label={t('Source')} className="flex h-full min-h-0 flex-col">
            <header className="flex h-14 shrink-0 items-center gap-1 ps-5 pe-3 text-[13px] text-muted-foreground">
                <span className="flex-1">
                    {t('Source :number of :total', { number: position + 1, total: message.sources.length })}
                </span>
                <IconButton
                    label={t('Previous source')}
                    disabled={position <= 0}
                    onClick={() => onNumber(message.sources[position - 1].number)}
                >
                    <ChevronLeftIcon />
                </IconButton>
                <IconButton
                    label={t('Next source')}
                    disabled={position >= message.sources.length - 1}
                    onClick={() => onNumber(message.sources[position + 1].number)}
                >
                    <ChevronRightIcon />
                </IconButton>
                <IconButton label={t('Close')} onClick={onClose}>
                    <XIcon />
                </IconButton>
            </header>
            <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 text-[15px] leading-relaxed" dir="auto">
                {problem && <p className="text-destructive">{problem}</p>}
                {!source && !problem && <Skeleton className="h-40 w-full" />}
                {source && (
                    <>
                        <h2 className="text-base font-semibold tracking-tight">{source.title}</h2>
                        <p className="mb-4 text-[13px] text-muted-foreground">
                            {new URL(source.url).hostname}, {shortDate(source.read_at)}
                        </p>
                        {paragraphs.map((paragraph, index) =>
                            index === best ? (
                                <p key={index} className="my-3">
                                    <mark
                                        ref={mark}
                                        className="rounded bg-mark box-decoration-clone px-0.5 py-0.5 text-foreground"
                                    >
                                        {paragraph}
                                    </mark>
                                </p>
                            ) : (
                                <p key={index} className="my-3 text-muted-foreground">
                                    {paragraph}
                                </p>
                            ),
                        )}
                    </>
                )}
            </div>
            {source && (
                <footer className="flex shrink-0 flex-col gap-3 border-t px-5 py-4">
                    <p className="text-[13px] text-muted-foreground">
                        {t('This copy of the page stays here even if the site changes.')}
                    </p>
                    <Button
                        variant="outline"
                        className="self-start"
                        nativeButton={false}
                        render={<a href={source.url} target="_blank" rel="noopener noreferrer nofollow" />}
                    >
                        <GlobeIcon />
                        {t('Open the site')}
                    </Button>
                </footer>
            )}
        </section>
    );
}
