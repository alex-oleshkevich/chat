import { ArrowUpIcon, CornerLeftUpIcon, SparklesIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';

import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { t } from '@/lib/i18n';

interface Picked {
    tag: string;
    html: string;
    text: string | null;
    color: string;
    background: string;
    size: number;
    weight: string;
    align: string;
    radius: number;
    padding: number;
}

type Told = ({ type: 'picked' } & Picked) | { type: 'whole'; html: string };

interface PageEditorProps {
    raw: string;
    title: string;
    onSave: (html: string) => void;
    onCancel: () => void;
    /** Sends a request about the picked element to the model. */
    onAsk?: (text: string) => void;
}

function hex(color: string) {
    const [red = 0, green = 0, blue = 0, alpha = 1] = color.match(/[\d.]+/g)?.map(Number) ?? [];

    return alpha === 0
        ? '#ffffff'
        : `#${[red, green, blue].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
}

export function PageEditor({ raw, title, onSave, onCancel, onAsk }: PageEditorProps) {
    const frame = useRef<HTMLIFrameElement>(null);
    const [picked, setPicked] = useState<Picked>();
    const [changed, setChanged] = useState(false);
    const [wish, setWish] = useState('');

    const hear = useEffectEvent((event: MessageEvent<Told>) => {
        // The page has no origin of its own, so its window is the only thing to recognize it by.
        if (event.source !== frame.current?.contentWindow) {
            return;
        }
        if (event.data.type === 'picked') {
            setPicked(event.data);
        }
        if (event.data.type === 'whole') {
            onSave(event.data.html);
        }
    });
    useEffect(() => {
        const listener = (event: MessageEvent<Told>) => hear(event);
        addEventListener('message', listener);

        return () => removeEventListener('message', listener);
    }, []);

    const tell = (message: object) => frame.current?.contentWindow?.postMessage(message, '*');
    const style = (name: string, value: string) => {
        setChanged(true);
        tell({ type: 'style', name, value });
    };

    return (
        <div className="flex size-full min-h-0 flex-col gap-2 lg:flex-row">
            <iframe
                ref={frame}
                src={`${raw}&edit=true`}
                title={title}
                sandbox="allow-scripts"
                className="min-h-0 w-full flex-1 rounded-xl bg-white"
            />
            <aside
                aria-label={t('Edit by hand')}
                className="flex max-h-[45%] w-full shrink-0 flex-col gap-4 overflow-y-auto rounded-xl bg-card p-4 shadow-hairline lg:max-h-none lg:w-64"
            >
                {picked ? (
                    <>
                        <header className="flex items-center gap-1">
                            <h2 className="flex-1 font-mono text-[13px] text-muted-foreground">{picked.tag}</h2>
                            <IconButton label={t('Take the outer element')} onClick={() => tell({ type: 'up' })}>
                                <CornerLeftUpIcon />
                            </IconButton>
                            <IconButton
                                label={t('Remove the element')}
                                onClick={() => {
                                    setChanged(true);
                                    setPicked(undefined);
                                    tell({ type: 'remove' });
                                }}
                            >
                                <Trash2Icon />
                            </IconButton>
                        </header>
                        {picked.text !== null && (
                            <Textarea
                                key={picked.html.slice(0, 40)}
                                aria-label={t('Text')}
                                defaultValue={picked.text}
                                onBlur={(event) => {
                                    if (event.target.value !== picked.text) {
                                        setChanged(true);
                                        tell({ type: 'text', value: event.target.value });
                                    }
                                }}
                            />
                        )}
                        <Row label={t('Text color')}>
                            <Color value={hex(picked.color)} onChange={(value) => style('color', value)} />
                        </Row>
                        <Row label={t('Background')}>
                            <Color
                                value={hex(picked.background)}
                                onChange={(value) => style('background-color', value)}
                            />
                        </Row>
                        <Row label={t('Text size')}>
                            <Pixels value={picked.size} onChange={(value) => style('font-size', value)} />
                        </Row>
                        <Row label={t('Inner space')}>
                            <Pixels value={picked.padding} onChange={(value) => style('padding', value)} />
                        </Row>
                        <Row label={t('Round corners')}>
                            <Pixels value={picked.radius} onChange={(value) => style('border-radius', value)} />
                        </Row>
                        {onAsk && (
                            <form
                                className="flex flex-col gap-2 border-t pt-4"
                                onSubmit={(event) => {
                                    event.preventDefault();
                                    if (wish.trim()) {
                                        onAsk(
                                            t('In “:title” change this element: :wish', { title, wish: wish.trim() }) +
                                                `\n\n\`\`\`html\n${picked.html.slice(0, 1500)}\n\`\`\``,
                                        );
                                        setWish('');
                                        onCancel();
                                    }
                                }}
                            >
                                <label htmlFor="wish" className="flex items-center gap-2 font-medium">
                                    <SparklesIcon className="size-4 text-brand" />
                                    {t('Or say what to change')}
                                </label>
                                <Textarea id="wish" value={wish} onChange={(event) => setWish(event.target.value)} />
                                <Button type="submit" size="sm" variant="brand" disabled={!wish.trim()}>
                                    <ArrowUpIcon />
                                    {t('Send')}
                                </Button>
                            </form>
                        )}
                    </>
                ) : (
                    <p className="text-muted-foreground">{t('Click anything on the page to change it.')}</p>
                )}
                <footer className="mt-auto flex gap-2 pt-2">
                    <Button size="sm" disabled={!changed} onClick={() => tell({ type: 'save' })}>
                        {t('Save')}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={onCancel}>
                        {t('Cancel')}
                    </Button>
                </footer>
            </aside>
        </div>
    );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
    return (
        <label className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">{label}</span>
            {children}
        </label>
    );
}

function Color({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    return (
        <input
            type="color"
            value={value}
            className="h-8 w-14 rounded-md bg-transparent"
            onChange={(event) => onChange(event.target.value)}
        />
    );
}

function Pixels({ value, onChange }: { value: number; onChange: (value: string) => void }) {
    return (
        <Input
            type="number"
            min={0}
            max={400}
            className="h-8 w-20"
            value={Math.round(value)}
            onChange={(event) => onChange(`${event.target.value}px`)}
        />
    );
}
