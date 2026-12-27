import { Diagram } from '@/components/artifact/diagram';
import { Sheet } from '@/components/artifact/sheet';
import { Markdown } from '@/components/chat/markdown';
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
            return (
                <div className="grid size-full overflow-auto rounded-xl bg-card p-6 shadow-hairline *:my-auto">
                    <Diagram source={artifact.content}>
                        <div>
                            <p className="mb-4 text-destructive">
                                {t('This diagram has a mistake, so here is its text.')}
                            </p>
                            <pre className="font-mono text-[13px] whitespace-pre-wrap">{artifact.content}</pre>
                        </div>
                    </Diagram>
                </div>
            );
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
