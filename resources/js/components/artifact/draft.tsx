import { XIcon } from 'lucide-react';
import { useEffect, useMemo, useRef, type ReactNode } from 'react';

import { Markdown } from '@/components/chat/markdown';
import { IconButton } from '@/components/icon-button';
import { Spinner } from '@/components/ui/spinner';
import { partsOf, rowsOf, type Draft } from '@/lib/draft';
import { t } from '@/lib/i18n';

interface DraftViewProps {
    draft: Draft;
    onClose: () => void;
}

/** What the model is making now, while it is being written. */
export function DraftView({ draft, onClose }: DraftViewProps) {
    const { kind, title, content } = useMemo(() => partsOf(draft), [draft]);
    const looks = kind === 'page' ? /<body[\s>]/i.test(content) : kind === 'drawing' && content.includes('<svg');

    return (
        <section aria-label={title} aria-busy className="flex h-full min-h-0 min-w-0 flex-col">
            <header className="flex min-h-14 shrink-0 items-center gap-2.5 px-3 py-2">
                <Spinner className="ms-1 size-4 shrink-0 text-brand" />
                <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight">{title}</h2>
                <span className="text-[13px] text-muted-foreground">{t('Being made')}</span>
                <IconButton label={t('Close')} onClick={onClose}>
                    <XIcon />
                </IconButton>
            </header>
            <div className="flex min-h-0 flex-1 px-3 pb-3">
                {looks ? (
                    <GrowingPage key={draft.call_id} html={content} />
                ) : kind === 'page' || kind === 'drawing' ? (
                    <p className="grid size-full place-items-center rounded-xl bg-card text-muted-foreground shadow-hairline">
                        {t('Choosing colors and fonts')}
                    </p>
                ) : (
                    <Following text={content}>
                        {kind === 'document' ? (
                            <article className="mx-auto max-w-[740px] px-6 py-10 md:px-12">
                                <Markdown text={content} growing />
                            </article>
                        ) : kind === 'sheet' ? (
                            <Rows content={content} />
                        ) : (
                            <pre className="p-5 font-mono text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                                {content}
                            </pre>
                        )}
                    </Following>
                )}
            </div>
        </section>
    );
}

const NEAR = 120;

/** Stays at the last line until the person scrolls away from it. */
function Following({ text, children }: { text: string; children: ReactNode }) {
    const box = useRef<HTMLDivElement>(null);
    const away = useRef(false);

    useEffect(() => {
        if (box.current && !away.current) {
            box.current.scrollTop = box.current.scrollHeight;
        }
    }, [text]);

    return (
        <div
            ref={box}
            className="size-full overflow-y-auto rounded-xl bg-card shadow-hairline"
            onScroll={({ currentTarget: { scrollHeight, scrollTop, clientHeight } }) => {
                away.current = scrollHeight - scrollTop - clientHeight > NEAR;
            }}
        >
            {children}
        </div>
    );
}

function Rows({ content }: { content: string }) {
    const [head = [], ...rows] = rowsOf(content);

    return (
        <table className="w-full text-[13.5px] tabular-nums">
            <thead>
                <tr className="text-start text-muted-foreground">
                    {head.map((cell, index) => (
                        <th key={index} className="border-b px-4 py-2.5 text-start font-medium">
                            {String(cell ?? '')}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {rows.map((row, index) => (
                    <tr key={index} className="border-b">
                        {row.map((cell, column) => (
                            <td key={column} className="px-4 py-2.5">
                                {String(cell ?? '')}
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

// The page is written by a model, so while it grows it runs no scripts and loads nothing but our fonts.
const START =
    '<!doctype html><meta http-equiv="content-security-policy" content="default-src \'none\'; ' +
    `style-src 'unsafe-inline' ${location.origin}/fonts/; font-src data: ${location.origin}/fonts/; img-src data: ${location.origin}/files/">` +
    '<link rel="stylesheet" href="/fonts/all.css">';

function GrowingPage({ html }: { html: string }) {
    const frame = useRef<HTMLIFrameElement>(null);
    const written = useRef(0);

    useEffect(() => {
        const page = frame.current?.contentDocument;
        if (!page) {
            return;
        }
        if (written.current === 0) {
            page.open();
            page.write(START);
        }
        const view = page.scrollingElement;
        const follows = !view || view.scrollHeight - view.scrollTop - view.clientHeight < NEAR;
        page.write(html.slice(written.current));
        written.current = html.length;
        for (const picture of page.querySelectorAll<HTMLImageElement>('img[src^="file:"]')) {
            picture.src = `/files/${picture.getAttribute('src')?.slice(5)}?small=true`;
        }
        if (follows) {
            page.scrollingElement?.scrollTo({ top: page.scrollingElement.scrollHeight, behavior: 'instant' });
        }
    }, [html]);

    return (
        <iframe
            ref={frame}
            title={t('Being made')}
            sandbox="allow-same-origin"
            className="size-full rounded-xl bg-white"
        />
    );
}
