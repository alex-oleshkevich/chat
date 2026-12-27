import {
    ArrowUpIcon,
    CheckIcon,
    CornerLeftUpIcon,
    MessageSquarePlusIcon,
    Redo2Icon,
    SparklesIcon,
    Trash2Icon,
    Undo2Icon,
} from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import type { OpenedArtifact } from '@/types';
import { cn } from 'cn';

interface Picked {
    tag: string;
    /** The path to the element in the page. */
    place: string;
    html: string;
    text: string | null;
    color: string;
    background: string;
    size: number;
    radius: number;
    padding: number;
}

type Told =
    | ({ type: 'picked' } & Picked)
    | { type: 'none' }
    | { type: 'steps'; past: number; future: number }
    | { type: 'whole'; html: string };

interface PageEditorProps extends Omit<OpenedArtifact, 'versions'> {
    raw: string;
    frameClass: string;
    onSave: (html: string) => void;
    onTouched: (touched: boolean) => void;
    onCancel: () => void;
    onCommentsChange: () => void;
}

function hex(color: string) {
    const [red = 0, green = 0, blue = 0, alpha = 1] = color.match(/[\d.]+/g)?.map(Number) ?? [];

    return alpha === 0
        ? '#ffffff'
        : `#${[red, green, blue].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
}

export function PageEditor({
    artifact,
    comments,
    brand,
    raw,
    frameClass,
    onSave,
    onTouched,
    onCancel,
    onCommentsChange,
}: PageEditorProps) {
    const frame = useRef<HTMLIFrameElement>(null);
    const [picked, setPicked] = useState<Picked>();
    const [steps, setSteps] = useState({ past: 0, future: 0 });
    const [working, setWorking] = useState(false);
    const base = `/artifacts/${artifact.uid}`;
    const { mine } = artifact;

    const hear = useEffectEvent((event: MessageEvent<Told>) => {
        // The page has no origin of its own, so its window is the only thing to recognize it by.
        if (event.source !== frame.current?.contentWindow) {
            return;
        }
        const told = event.data;
        if (told.type === 'picked') {
            setPicked(told);
        }
        if (told.type === 'none') {
            setPicked(undefined);
        }
        if (told.type === 'steps') {
            setSteps(told);
            onTouched(told.past > 0);
        }
        if (told.type === 'whole') {
            onSave(told.html);
        }
    });
    useEffect(() => {
        const listener = (event: MessageEvent<Told>) => hear(event);
        addEventListener('message', listener);

        return () => removeEventListener('message', listener);
    }, []);

    const post = (message: object) => frame.current?.contentWindow?.postMessage(message, '*');
    // While the model rewrites the chosen element, nothing else may be chosen or changed.
    const tell = (message: object) => working || post(message);
    const style = (name: string, value: string) => tell({ type: 'style', name, value });

    async function attempt(work: () => Promise<void>) {
        setWorking(true);
        try {
            await work();

            return true;
        } catch (error) {
            toast.error(reason(error));

            return false;
        } finally {
            setWorking(false);
        }
    }

    const change = (wish: string) =>
        attempt(async () => {
            const { html } = await send<{ html: string }>('POST', `${base}/element`, { html: picked?.html, wish });
            post({ type: 'replace', html });
        });
    const comment = (text: string) =>
        attempt(async () => {
            await send('POST', `${base}/comments`, { text, place: picked?.place });
            onCommentsChange();
        });
    const close = (id: number) =>
        attempt(async () => {
            await send('DELETE', `${base}/comments/${id}`);
            onCommentsChange();
        });

    return (
        <div className="flex size-full min-h-0 flex-col gap-2 lg:flex-row">
            <div className="flex min-h-0 min-w-0 flex-1">
                <iframe
                    ref={frame}
                    src={`${raw}&edit=true`}
                    title={artifact.title}
                    sandbox="allow-scripts"
                    inert={working}
                    className={cn('size-full rounded-xl bg-white', frameClass, working && 'opacity-70')}
                />
            </div>
            <aside
                aria-label={mine ? t('Edit by hand') : t('Comments')}
                className="flex max-h-[45%] w-full shrink-0 flex-col gap-4 overflow-y-auto rounded-xl bg-card p-4 shadow-hairline lg:max-h-none lg:w-72"
            >
                <div className="flex items-center gap-1">
                    {mine && (
                        <>
                            <IconButton
                                label={t('Undo')}
                                disabled={steps.past === 0 || working}
                                onClick={() => tell({ type: 'undo' })}
                            >
                                <Undo2Icon />
                            </IconButton>
                            <IconButton
                                label={t('Redo')}
                                disabled={steps.future === 0 || working}
                                onClick={() => tell({ type: 'redo' })}
                            >
                                <Redo2Icon />
                            </IconButton>
                        </>
                    )}
                    <Button
                        size="sm"
                        variant={steps.past > 0 ? 'ghost' : 'outline'}
                        className="ms-auto"
                        onClick={onCancel}
                    >
                        {steps.past > 0 ? t('Cancel') : mine ? t('Finish editing') : t('Close')}
                    </Button>
                    {steps.past > 0 && (
                        <Button size="sm" disabled={working} onClick={() => tell({ type: 'save' })}>
                            {t('Save')}
                        </Button>
                    )}
                </div>
                {picked ? (
                    <header className="flex items-center gap-1">
                        <h2 className="flex-1 truncate font-medium">{picked.text?.trim() || part(picked.tag)}</h2>
                        <IconButton
                            label={t('Take the outer element')}
                            disabled={working}
                            onClick={() => tell({ type: 'up' })}
                        >
                            <CornerLeftUpIcon />
                        </IconButton>
                        {mine && (
                            <IconButton
                                label={t('Remove the element')}
                                disabled={working}
                                onClick={() => tell({ type: 'remove' })}
                            >
                                <Trash2Icon />
                            </IconButton>
                        )}
                    </header>
                ) : (
                    <p className="text-muted-foreground">
                        {mine
                            ? t('Click anything on the page to change it.')
                            : t('Click anything on the page to comment on it.')}
                    </p>
                )}
                {picked && mine && (
                    <>
                        <Ask
                            key={`wish ${picked.place}`}
                            id="wish"
                            icon={<SparklesIcon className="size-4 text-brand" />}
                            label={t('Say what to change')}
                            hint={t('For example: make it calmer and add a second button')}
                            action={t('Change')}
                            working={working}
                            onSend={change}
                        />
                        {picked.text !== null && (
                            <Textarea
                                key={`${picked.place} ${picked.text}`}
                                aria-label={t('Text')}
                                defaultValue={picked.text}
                                onBlur={(event) =>
                                    event.target.value !== picked.text &&
                                    tell({ type: 'text', value: event.target.value })
                                }
                            />
                        )}
                        <Color
                            label={t('Text color')}
                            value={hex(picked.color)}
                            brand={brand}
                            onChange={(value) => style('color', value)}
                        />
                        <Color
                            label={t('Background')}
                            value={hex(picked.background)}
                            brand={brand}
                            onChange={(value) => style('background-color', value)}
                        />
                        <Pixels
                            label={t('Text size')}
                            value={picked.size}
                            onChange={(value) => style('font-size', value)}
                        />
                        <Pixels
                            label={t('Inner space')}
                            value={picked.padding}
                            onChange={(value) => style('padding', value)}
                        />
                        <Pixels
                            label={t('Round corners')}
                            value={picked.radius}
                            onChange={(value) => style('border-radius', value)}
                        />
                    </>
                )}
                {(picked || comments.length > 0) && (
                    <section aria-label={t('Comments')} className="flex flex-col gap-3 border-t pt-4">
                        {picked && (
                            <Ask
                                key={`comment ${picked.place}`}
                                id="comment"
                                icon={<MessageSquarePlusIcon className="size-4" />}
                                label={t('Leave a comment here')}
                                action={t('Comment')}
                                working={working}
                                onSend={comment}
                            />
                        )}
                        <ul className="flex flex-col gap-1">
                            {comments.map((item) => (
                                <li key={item.id} className="flex items-start gap-1">
                                    <button
                                        type="button"
                                        className="min-w-0 flex-1 rounded-lg p-2 text-start hover:bg-accent"
                                        onClick={() => tell({ type: 'find', place: item.place })}
                                    >
                                        <span className="block wrap-anywhere">{item.text}</span>
                                        <span className="block text-xs text-muted-foreground">
                                            {item.author}, {shortDate(item.created_at)}
                                        </span>
                                    </button>
                                    {(mine || item.mine) && (
                                        <IconButton label={t('Done')} onClick={() => close(item.id)}>
                                            <CheckIcon />
                                        </IconButton>
                                    )}
                                </li>
                            ))}
                        </ul>
                    </section>
                )}
            </aside>
        </div>
    );
}

function part(tag: string) {
    if (tag === 'body') {
        return t('The whole page');
    }

    return tag === 'img' || tag === 'svg' ? t('Picture') : t('Part of the page');
}

interface AskProps {
    id: string;
    icon: ReactNode;
    label: string;
    hint?: string;
    action: string;
    working: boolean;
    /** Tells if the words are no longer needed. */
    onSend: (text: string) => Promise<boolean>;
}

function Ask({ id, icon, label, hint, action, working, onSend }: AskProps) {
    const [text, setText] = useState('');

    async function submit() {
        if (text.trim() && !working && (await onSend(text.trim()))) {
            setText('');
        }
    }

    return (
        <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
                event.preventDefault();
                void submit();
            }}
        >
            <label htmlFor={id} className="flex items-center gap-2 font-medium">
                {icon}
                {label}
            </label>
            <Textarea
                id={id}
                dir="auto"
                maxLength={1000}
                placeholder={hint}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        void submit();
                    }
                }}
            />
            <Button type="submit" size="sm" variant="outline" className="self-end" disabled={!text.trim() || working}>
                {working ? <Spinner /> : <ArrowUpIcon />}
                {action}
            </Button>
        </form>
    );
}

interface ColorProps {
    label: string;
    value: string;
    brand: string[];
    onChange: (value: string) => void;
}

function Color({ label, value, brand, onChange }: ColorProps) {
    return (
        <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">{label}</span>
            <span className="flex items-center gap-1.5">
                {brand.map((color) => (
                    <button
                        key={color}
                        type="button"
                        aria-label={`${label} ${color}`}
                        className="size-6 rounded-full shadow-hairline"
                        style={{ backgroundColor: color }}
                        onClick={() => onChange(color)}
                    />
                ))}
                <input
                    type="color"
                    aria-label={label}
                    value={value}
                    className="h-8 w-12 rounded-md bg-transparent"
                    onChange={(event) => onChange(event.target.value)}
                />
            </span>
        </div>
    );
}

interface PixelsProps {
    label: string;
    value: number;
    onChange: (value: string) => void;
}

function Pixels({ label, value, onChange }: PixelsProps) {
    return (
        <label className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">{label}</span>
            <Input
                type="number"
                min={0}
                max={400}
                className="h-8 w-20"
                value={Math.round(value)}
                onChange={(event) => onChange(`${event.target.value}px`)}
            />
        </label>
    );
}
