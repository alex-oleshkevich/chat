import { useEffect, useId, useState, type ReactNode } from 'react';

import { Spinner } from '@/components/ui/spinner';

interface DiagramProps {
    source: string;
    /** Shown when the text is not a diagram. */
    children: ReactNode;
}

const LEAST_WIDTH = 560;

function look() {
    const style = getComputedStyle(document.documentElement);
    const color = (name: string) => style.getPropertyValue(`--${name}`).trim();
    const [text, soft, brand, paper, muted, line] = [
        'foreground',
        'brand-soft',
        'brand',
        'card',
        'muted',
        'muted-foreground',
    ].map(color);

    return {
        theme: 'base' as const,
        fontFamily: getComputedStyle(document.body).fontFamily,
        themeVariables: {
            darkMode: document.documentElement.classList.contains('dark'),
            fontSize: '14px',
            background: paper,
            primaryColor: soft,
            primaryTextColor: text,
            primaryBorderColor: brand,
            secondaryColor: muted,
            tertiaryColor: muted,
            lineColor: line,
            textColor: text,
            clusterBkg: muted,
            clusterBorder: muted,
            edgeLabelBackground: paper,
            noteBkgColor: muted,
            noteBorderColor: muted,
            noteTextColor: text,
            activationBkgColor: soft,
        },
        themeCSS: `.node rect, .actor, .cluster rect, .note, .labelBox { rx: 10px; ry: 10px }
            .node :is(rect, polygon, circle, path), .actor { stroke-width: 1px; stroke-opacity: 0.45 }
            .edgeLabel, .messageText { font-size: 13px }`,
        flowchart: { curve: 'basis' as const, padding: 14, nodeSpacing: 40, rankSpacing: 48 },
    };
}

export function Diagram({ source, children }: DiagramProps) {
    const id = `diagram-${useId().replaceAll(/\W/g, '')}`;
    const [drawn, setDrawn] = useState<{ source: string; svg?: string }>();

    useEffect(() => {
        let ignore = false;
        void Promise.all([import('mermaid'), document.fonts.ready])
            .then(async ([{ default: mermaid }]) => {
                mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', ...look() });
                await mermaid.parse(source);

                return mermaid.render(id, source);
            })
            .then(
                ({ svg }) => !ignore && setDrawn({ source, svg }),
                () => !ignore && setDrawn({ source }),
            );

        return () => {
            ignore = true;
        };
    }, [id, source]);

    if (drawn?.source !== source) {
        return <Spinner className="m-auto" />;
    }
    if (!drawn.svg) {
        return children;
    }
    const width = Number(/max-width: ([\d.]+)px/.exec(drawn.svg)?.[1] ?? 0);

    return (
        <div className="overflow-x-auto" tabIndex={0}>
            <div
                className="[&>svg]:mx-auto [&>svg]:h-auto"
                // Words in a wide diagram would be too small on a phone, so it scrolls sideways there.
                style={{ minWidth: Math.min(width, LEAST_WIDTH) }}
                dangerouslySetInnerHTML={{ __html: drawn.svg }}
            />
        </div>
    );
}
