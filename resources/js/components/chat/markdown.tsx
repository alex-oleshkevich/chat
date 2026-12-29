import { memo, useEffect, useMemo, useState, useSyncExternalStore, type MouseEvent } from 'react';

import { Diagram } from '@/components/artifact/diagram';
import { highlight } from '@/lib/highlight';
import { t } from '@/lib/i18n';
import { GrowingMarkdown, render } from '@/lib/markdown';
import { math } from '@/lib/math';

interface MarkdownProps {
    text: string;
    growing: boolean;
    /** Numbers in square brackets open the sources of the answer. */
    onCite?: (number: number, sentence: string) => void;
    /** The only addresses that may be links, one in a line. */
    links?: string;
}

function sentenceAround(button: HTMLElement) {
    const block = button.closest('p, li, td, h1, h2, h3, h4');
    const before = document.createRange();
    before.selectNodeContents(block ?? button);
    before.setEndBefore(button);

    return (
        before
            .toString()
            .split(/(?<=[.!?])\s/)
            .at(-1) ?? ''
    );
}

async function copyCode(event: MouseEvent<HTMLDivElement>) {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-copy]');
    const code = button?.closest('.code')?.querySelector('code');
    if (!button || !code) {
        return;
    }

    await navigator.clipboard.writeText(code.textContent);
    button.textContent = t('Copied');
    setTimeout(() => (button.textContent = t('Copy')), 1500);
}

export const Markdown = memo(function Markdown({ text, growing, onCite, links }: MarkdownProps) {
    const cites = onCite !== undefined;
    const formulas = useSyncExternalStore(math.subscribe, math.ready);
    // Finished blocks are kept inside, so the parser starts again only when they would look different.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const parser = useMemo(() => new GrowingMarkdown(cites, links), [cites, links, formulas]);
    const blocks = growing ? parser.update(text) : render(text, cites, links);

    function click(event: MouseEvent<HTMLDivElement>) {
        const cite = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-source]');
        if (cite) {
            onCite?.(Number(cite.dataset.source), sentenceAround(cite));
        } else {
            void copyCode(event);
        }
    }

    return (
        <div className="prose-chat" dir="auto" onClick={click}>
            {blocks.map((block, index) =>
                block.code ? (
                    block.code.language === 'mermaid' && !(growing && index === blocks.length - 1) ? (
                        <div key={index}>
                            <div className="rounded-2xl p-4 shadow-hairline">
                                <Diagram source={block.code.text} still={links !== undefined}>
                                    <Code {...block.code} open={false} />
                                </Diagram>
                            </div>
                        </div>
                    ) : (
                        <Code key={index} {...block.code} open={growing && index === blocks.length - 1} />
                    )
                ) : (
                    <Html key={index} html={block.html} />
                ),
            )}
        </div>
    );
});

const Html = memo(function Html({ html }: { html: string }) {
    return <div dangerouslySetInnerHTML={{ __html: html }} />;
});

interface CodeProps {
    text: string;
    language: string;
    open: boolean;
}

const Code = memo(function Code({ text, language, open }: CodeProps) {
    const [colored, setColored] = useState<{ text: string; html: string }>();

    useEffect(() => {
        if (open) {
            return;
        }
        let ignore = false;
        void highlight(text.replace(/\n$/, ''), language).then((html) => {
            if (html && !ignore) {
                setColored({ text, html });
            }
        });

        return () => {
            ignore = true;
        };
    }, [text, language, open]);

    return (
        <div>
            <div className="code" dir="ltr">
                <div className="code-head">
                    <span>{language}</span>
                    <button type="button" data-copy>
                        {t('Copy')}
                    </button>
                </div>
                <pre tabIndex={0}>
                    {colored?.text === text ? (
                        <code dangerouslySetInnerHTML={{ __html: colored.html }} />
                    ) : (
                        <code>{text}</code>
                    )}
                </pre>
            </div>
        </div>
    );
});
