import { ListIcon, SearchIcon } from 'lucide-react';
import { useEffect, useEffectEvent, useState } from 'react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { Marked } from '@/components/search-palette';
import { Input } from '@/components/ui/input';
import { useMessageScroller } from '@/components/ui/message-scroller';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';

interface Mark {
    id: number;
    /** A question, or the text around the words with the words marked. */
    text: string;
    created_at: number;
}

interface ContentsProps {
    uid: string;
    onFind: (id: number) => Promise<boolean>;
}

const TYPING_MS = 200;

/** The questions of the whole chat and the search in it, the part that is not loaded included. */
export function Contents({ uid, onFind }: ContentsProps) {
    const [open, setOpen] = useState(false);
    const [text, setText] = useState('');
    /** With the words they answer to, as the next answer takes a moment. */
    const [found, setFound] = useState<{ words: string; marks: Mark[] }>();
    const [target, setTarget] = useState<Mark>();
    const { scrollToMessage } = useMessageScroller();

    useEffect(() => {
        if (!open) {
            return;
        }
        const abort = new AbortController();
        const timer = setTimeout(
            () => {
                send<Mark[]>('GET', `/c/${uid}/search?q=${encodeURIComponent(text)}`, undefined, abort.signal).then(
                    (marks) => setFound({ words: text, marks }),
                    (error: unknown) => {
                        if (!abort.signal.aborted) {
                            toast.error(reason(error));
                        }
                    },
                );
            },
            text ? TYPING_MS : 0,
        );

        return () => {
            clearTimeout(timer);
            abort.abort();
        };
    }, [open, uid, text]);

    const show = useEffectEvent((mark: Mark) => {
        scrollToMessage(String(mark.id), { align: 'start', behavior: 'instant' });
        light(mark);
    });

    // The message may have been loaded a moment ago, so it has to get its place on the page first.
    useEffect(() => {
        if (!target) {
            return;
        }
        const frame = requestAnimationFrame(() => show(target));

        return () => cancelAnimationFrame(frame);
    }, [target]);

    useEffect(() => dim, []);

    async function go(mark: Mark) {
        setOpen(false);
        if (await onFind(mark.id)) {
            setTarget({ ...mark });
        }
    }

    function change(next: boolean) {
        setOpen(next);
        if (next) {
            dim();
        }
    }

    return (
        <Popover open={open} onOpenChange={change}>
            <PopoverTrigger
                render={
                    <IconButton label={t('Contents and search in this chat')} className="pointer-coarse:size-11">
                        <ListIcon />
                    </IconButton>
                }
            />
            <PopoverContent
                align="end"
                aria-label={t('Contents and search in this chat')}
                className="flex max-h-[min(60dvh,var(--available-height))] w-96 max-w-[calc(100vw-24px)] flex-col gap-0 p-0"
            >
                <div className="relative border-b p-2">
                    <SearchIcon className="pointer-events-none absolute start-4.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        type="search"
                        aria-label={t('Find in this chat')}
                        placeholder={t('Find in this chat')}
                        className="ps-9"
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                    />
                </div>
                <ul
                    className="min-h-0 flex-1 overflow-y-auto p-1"
                    aria-label={found?.words ? t('Found') : t('Questions')}
                >
                    {found?.marks.map((mark) => (
                        <li key={mark.id}>
                            <button
                                type="button"
                                className="flex w-full items-baseline gap-3 rounded-lg px-2.5 py-1.5 text-start hover:bg-accent pointer-coarse:min-h-11"
                                onClick={() => void go(mark)}
                            >
                                <span className="line-clamp-2 min-w-0 flex-1 wrap-anywhere">
                                    <Marked text={mark.text} />
                                </span>
                                <span className="text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                                    {shortDate(mark.created_at)}
                                </span>
                            </button>
                        </li>
                    ))}
                </ul>
                {found?.marks.length === 0 && (
                    <p role="status" className="px-3.5 pb-3 text-muted-foreground">
                        {t('Nothing found')}
                    </p>
                )}
            </PopoverContent>
        </Popover>
    );
}

const FOUND = 'found';

/** Colors the found words inside the message without touching what React has drawn. */
function light({ id, text }: Mark) {
    const [, ...marked] = text.split('\u0002');
    const words = marked.map((piece) => piece.split('\u0003')[0].toLowerCase());
    const message = document.querySelector(`[data-message-id="${id}"]`);
    if (!message || words.length === 0) {
        return;
    }
    const ranges: Range[] = [];
    const walker = document.createTreeWalker(message, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const content = node.nodeValue?.toLowerCase() ?? '';
        for (const word of new Set(words)) {
            for (let from = content.indexOf(word); from >= 0; from = content.indexOf(word, from + word.length)) {
                const range = document.createRange();
                range.setStart(node, from);
                range.setEnd(node, from + word.length);
                ranges.push(range);
            }
        }
    }
    ranges[0]?.startContainer.parentElement?.scrollIntoView({ block: 'center' });
    if ('highlights' in CSS) {
        CSS.highlights.set(FOUND, new Highlight(...ranges));
    }
}

function dim() {
    if ('highlights' in CSS) {
        CSS.highlights.delete(FOUND);
    }
}
