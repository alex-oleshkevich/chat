import { useEffect, useId, useState, type ReactNode } from 'react';

import { Spinner } from '@/components/ui/spinner';
import { t } from '@/lib/i18n';

interface DiagramProps {
    source: string;
    /** Its shapes open nothing. */
    still?: boolean;
    /** Shown when the text is not a diagram. */
    children: ReactNode;
}

const LEAST_SCALE = 0.8;
const MARGIN = 40;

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
        flowchart: { curve: 'basis' as const, padding: 14, nodeSpacing: 40, rankSpacing: 48 },
    };
}

const SHARPNESS = 2;

/** The diagram as a picture, in the colors of the screen. */
export async function pictureOf(source: string) {
    const { default: mermaid } = await import('mermaid');
    const looks = look();
    // A picture sees no fonts of the page.
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', ...looks, fontFamily: 'Arial, sans-serif' });
    const { svg } = await mermaid.render('diagram-picture', source);

    const drawn = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
    const { width, height } = drawn.viewBox.baseVal;
    drawn.setAttribute('width', String(width * SHARPNESS));
    drawn.setAttribute('height', String(height * SHARPNESS));
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(drawn))}`;
    await image.decode();

    const canvas = document.createElement('canvas');
    canvas.width = image.width + 2 * MARGIN;
    canvas.height = image.height + 2 * MARGIN;
    const context = canvas.getContext('2d')!;
    context.fillStyle = looks.themeVariables.background;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, MARGIN, MARGIN);

    return new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error(t('The picture did not open.'))))),
    );
}

export function Diagram({ source, still, children }: DiagramProps) {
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
    const width = Number(/viewBox="[\d.-]+ [\d.-]+ ([\d.]+)/.exec(drawn.svg)?.[1] ?? 0);

    return (
        <div className="overflow-x-auto" tabIndex={0}>
            <div
                className="[&>svg]:mx-auto [&>svg]:h-auto"
                // Words in a wide diagram would be too small to read, so it scrolls sideways.
                style={{ minWidth: width * LEAST_SCALE }}
                dangerouslySetInnerHTML={{
                    __html: still ? drawn.svg.replace(/<(\/?)a(?=[\s>])/gi, '<$1g') : drawn.svg,
                }}
            />
        </div>
    );
}
