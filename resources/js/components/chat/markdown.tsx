import { memo, useEffect, useRef, useState, type MouseEvent } from 'react';

import { highlight } from '@/lib/highlight';
import { t } from '@/lib/i18n';
import { GrowingMarkdown, render, type Block } from '@/lib/markdown';

interface MarkdownProps {
    text: string;
    growing: boolean;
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

export const Markdown = memo(function Markdown({ text, growing }: MarkdownProps) {
    const parser = useRef<GrowingMarkdown>(null);
    let blocks: Block[];
    if (growing) {
        parser.current ??= new GrowingMarkdown();
        blocks = parser.current.update(text);
    } else {
        blocks = render(text);
    }

    return (
        <div className="prose-chat" dir="auto" onClick={copyCode}>
            {blocks.map((block, index) =>
                block.code ? (
                    <Code key={index} {...block.code} open={growing && index === blocks.length - 1} />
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
