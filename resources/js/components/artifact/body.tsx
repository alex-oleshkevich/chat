import { useEffect, useState } from 'react';

import { Sheet } from '@/components/artifact/sheet';
import { Markdown } from '@/components/chat/markdown';
import { Spinner } from '@/components/ui/spinner';
import { t } from '@/lib/i18n';
import type { Artifact } from '@/types';
import { cn } from 'cn';

interface ArtifactBodyProps {
    artifact: Pick<Artifact, 'kind' | 'title' | 'content'>;
    /** Where the page itself is served, apart from this site. */
    raw: string;
    frameClass?: string;
    onChange?: (content: string) => void;
}

export function ArtifactBody({ artifact, raw, frameClass, onChange }: ArtifactBodyProps) {
    switch (artifact.kind) {
        case 'page':
        case 'drawing':
            return (
                <iframe
                    key={raw}
                    src={raw}
                    title={artifact.title}
                    sandbox="allow-scripts allow-forms allow-modals"
                    className={cn('size-full rounded-xl bg-white', frameClass)}
                />
            );
        case 'document':
            return (
                <div className="size-full overflow-y-auto rounded-xl bg-card shadow-hairline">
                    <article className="mx-auto max-w-[740px] px-6 py-10 md:px-12">
                        <Markdown text={artifact.content} growing={false} />
                    </article>
                </div>
            );
        case 'sheet':
            return <Sheet key={raw} content={artifact.content} onChange={onChange} />;
        case 'diagram':
            return <Diagram source={artifact.content} />;
        case 'code':
            return (
                <div className="size-full overflow-auto">
                    <Markdown text={fence(artifact)} growing={false} />
                </div>
            );
    }
}

function fence({ title, content }: Pick<Artifact, 'title' | 'content'>) {
    const language = /\.(\w+)$/.exec(title)?.[1] ?? '';
    const longest = Math.max(2, ...[...content.matchAll(/`{3,}/g)].map((ticks) => ticks[0].length));
    const ticks = '`'.repeat(longest + 1);

    return `${ticks}${language}\n${content}\n${ticks}`;
}

function Diagram({ source }: { source: string }) {
    const [drawn, setDrawn] = useState<{ source: string; svg?: string }>();

    useEffect(() => {
        let ignore = false;
        void import('mermaid')
            .then(async ({ default: mermaid }) => {
                const dark = document.documentElement.classList.contains('dark');
                mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'neutral' });

                return mermaid.render(`diagram-${Date.now()}`, source);
            })
            .then(
                ({ svg }) => !ignore && setDrawn({ source, svg }),
                () => !ignore && setDrawn({ source }),
            );

        return () => {
            ignore = true;
        };
    }, [source]);

    if (drawn?.source !== source) {
        return <Spinner className="m-auto" />;
    }

    return (
        <div className="size-full overflow-auto rounded-xl bg-card p-6 shadow-hairline">
            {drawn.svg ? (
                <div className="[&>svg]:mx-auto" dangerouslySetInnerHTML={{ __html: drawn.svg }} />
            ) : (
                <>
                    <p className="mb-4 text-destructive">{t('This diagram has a mistake, so here is its text.')}</p>
                    <pre className="font-mono text-[13px] whitespace-pre-wrap">{source}</pre>
                </>
            )}
        </div>
    );
}
