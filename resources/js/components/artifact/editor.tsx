import {
    AlignCenterIcon,
    AlignLeftIcon,
    AlignRightIcon,
    ArrowUpIcon,
    BoldIcon,
    CheckIcon,
    CornerLeftUpIcon,
    ItalicIcon,
    MessageSquarePlusIcon,
    MousePointerClickIcon,
    Redo2Icon,
    SparklesIcon,
    Trash2Icon,
    Undo2Icon,
} from 'lucide-react';
import {
    useEffect,
    useEffectEvent,
    useImperativeHandle,
    useRef,
    useState,
    type ComponentProps,
    type ReactNode,
    type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import type { OpenedArtifact, Pointed } from '@/types';
import { cn } from 'cn';

interface Picked {
    tag: string;
    /** The path to the element in the page. */
    place: string;
    html: string;
    text: string | null;
    /** The first words inside of it. */
    name: string;
    /** Words selected with the mouse. */
    words: string;
    color: string;
    background: string;
    size: number;
    radius: number;
    padding: number;
    bold: boolean;
    italic: boolean;
    align: string;
}

export interface EditorHandle {
    save: () => Promise<boolean>;
    letGo: () => void;
}

type Told =
    | ({ type: 'picked' } & Picked)
    | { type: 'none' }
    | { type: 'scrolled'; top: number }
    | { type: 'steps'; past: number; future: number }
    | { type: 'whole'; html: string };

interface PageEditorProps extends Omit<OpenedArtifact, 'versions'> {
    raw: string;
    frameClass: string;
    /** The place in the bar above for what is done to the whole page. */
    tools: HTMLElement | null;
    /** The person asks for changes in the chat to the left. */
    withChat: boolean;
    busy: boolean;
    onSave: (html: string) => Promise<boolean>;
    onTouched: (touched: boolean) => void;
    onPick: (part?: Omit<Pointed, 'artifact' | 'title'>) => void;
    onCancel: () => void;
    onCommentsChange: () => void;
    ref?: Ref<EditorHandle>;
}

const MOST_HTML = 4000;

/** What the model needs to find the element, without the pictures that are written into the page. */
function toPart(picked: Picked): Omit<Pointed, 'artifact' | 'title'> {
    const whole = picked.tag === 'body';

    return {
        name: picked.words ? `“${picked.words.slice(0, 120)}”` : (!whole && picked.name) || part(picked.tag),
        place: picked.place,
        html: whole ? undefined : picked.html.replace(/data:[\w/+.-]+;base64,[\w+/=]+/g, 'data:').slice(0, MOST_HTML),
        words: picked.words.slice(0, MOST_HTML) || undefined,
    };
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
    tools,
    withChat,
    busy,
    onSave,
    onTouched,
    onPick,
    onCancel,
    onCommentsChange,
    ref,
}: PageEditorProps) {
    const frame = useRef<HTMLIFrameElement>(null);
    const [picked, setPicked] = useState<Picked>();
    const [steps, setSteps] = useState({ past: 0, future: 0 });
    const [working, setWorking] = useState(false);
    const base = `/artifacts/${artifact.uid}`;
    const { mine } = artifact;
    const locked = working || busy;
    const stood = useRef<{ place?: string; top: number }>({ top: 0 });
    const kept = useRef<(saved: boolean) => void>(undefined);
    const [reloads, setReloads] = useState(0);
    const [key] = useState(() => crypto.randomUUID());

    const hear = useEffectEvent((event: MessageEvent<Told & { key: string }>) => {
        // The page has no origin of its own, and it can lead its frame to another address. Only our script knows the key.
        if (event.source !== frame.current?.contentWindow || event.data?.key !== key) {
            return;
        }
        const told = event.data;
        if (told.type === 'picked') {
            setPicked(told);
            stood.current.place = told.place;
            onPick(toPart(told));
        }
        if (told.type === 'none') {
            setPicked(undefined);
            stood.current.place = undefined;
            onPick();
        }
        if (told.type === 'scrolled') {
            stood.current.top = told.top;
        }
        if (told.type === 'steps') {
            setSteps(told);
            onTouched(told.past > 0);
        }
        if (told.type === 'whole') {
            void onSave(told.html).then((saved) => kept.current?.(saved));
        }
    });
    useEffect(() => {
        const listener = (event: MessageEvent<Told & { key: string }>) => hear(event);
        addEventListener('message', listener);

        return () => removeEventListener('message', listener);
    }, []);

    useImperativeHandle(ref, () => ({
        save: () =>
            new Promise((resolve) => {
                kept.current = resolve;
                post({ type: 'save' });
            }),
        letGo: () => post({ type: 'drop' }),
    }));

    const post = (message: object) => frame.current?.contentWindow?.postMessage(message, '*');
    // While the model rewrites the chosen element, nothing else may be chosen or changed.
    const tell = (message: object) => locked || post(message);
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

    const bar = (
        <>
            {mine && (
                <>
                    <IconButton
                        label={t('Undo')}
                        disabled={steps.past === 0 || locked}
                        onClick={() => tell({ type: 'undo' })}
                    >
                        <Undo2Icon />
                    </IconButton>
                    <IconButton
                        label={t('Redo')}
                        disabled={steps.future === 0 || locked}
                        onClick={() => tell({ type: 'redo' })}
                    >
                        <Redo2Icon />
                    </IconButton>
                </>
            )}
            {steps.past > 0 && (
                <>
                    <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                            setReloads(reloads + 1);
                            onCancel();
                        }}
                    >
                        {t('Cancel')}
                    </Button>
                    <Button size="sm" variant="brand" disabled={locked} onClick={() => tell({ type: 'save' })}>
                        {t('Save')}
                    </Button>
                </>
            )}
        </>
    );

    return (
        <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            {tools && createPortal(bar, tools)}
            <div className="flex min-h-0 min-w-0 flex-1 p-3 md:p-5">
                <iframe
                    // A new address in the same frame would add a step to the history of the browser.
                    key={`${raw} ${reloads}`}
                    ref={frame}
                    src={`${raw}&edit=true#${key}`}
                    title={artifact.title}
                    sandbox="allow-scripts"
                    inert={working}
                    className={cn('size-full rounded-xl bg-white shadow-lift', frameClass, working && 'opacity-70')}
                    onLoad={() => {
                        setSteps({ past: 0, future: 0 });
                        onTouched(false);
                        post({ type: 'back', ...stood.current });
                    }}
                />
            </div>
            <aside
                aria-label={mine ? t('Edit by hand') : t('Comments')}
                className="flex max-h-[45%] w-full shrink-0 flex-col overflow-y-auto border-t bg-background *:border-b *:p-4 *:last:border-b-0 lg:max-h-none lg:w-72 lg:border-s lg:border-t-0"
            >
                {picked ? (
                    <header className="flex items-center gap-1 py-2.5!">
                        <h2 className="flex-1 truncate font-medium">{picked.name || part(picked.tag)}</h2>
                        <IconButton
                            label={t('Take the outer element')}
                            disabled={locked}
                            onClick={() => tell({ type: 'up' })}
                        >
                            <CornerLeftUpIcon />
                        </IconButton>
                        {mine && (
                            <IconButton
                                label={t('Remove the element')}
                                disabled={locked}
                                onClick={() => tell({ type: 'remove' })}
                            >
                                <Trash2Icon />
                            </IconButton>
                        )}
                    </header>
                ) : (
                    <div className="flex flex-col items-center gap-3 py-10! text-center text-muted-foreground">
                        <MousePointerClickIcon className="size-6" />
                        <p>
                            {!mine
                                ? t('Click anything on the page to comment on it.')
                                : withChat
                                  ? t('Click anything on the page, then change it here or ask for it in the chat.')
                                  : t('Click anything on the page to change it.')}
                        </p>
                    </div>
                )}
                {picked && mine && !withChat && (
                    <div>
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
                    </div>
                )}
                {picked && mine && (
                    <fieldset disabled={locked} className="contents *:border-b *:p-4">
                        <section className="flex flex-col gap-3">
                            <h3 className="font-medium">{t('Text')}</h3>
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
                            <div className="flex items-center justify-between">
                                <div role="group" aria-label={t('Letters')} className="flex rounded-lg bg-accent p-0.5">
                                    <Toggle
                                        label={t('Bold')}
                                        on={picked.bold}
                                        onClick={() => style('font-weight', picked.bold ? '400' : '700')}
                                    >
                                        <BoldIcon />
                                    </Toggle>
                                    <Toggle
                                        label={t('Italic')}
                                        on={picked.italic}
                                        onClick={() => style('font-style', picked.italic ? 'normal' : 'italic')}
                                    >
                                        <ItalicIcon />
                                    </Toggle>
                                </div>
                                <div role="group" aria-label={t('Align')} className="flex rounded-lg bg-accent p-0.5">
                                    {(
                                        [
                                            ['left', t('To the left'), AlignLeftIcon],
                                            ['center', t('To the center'), AlignCenterIcon],
                                            ['right', t('To the right'), AlignRightIcon],
                                        ] as const
                                    ).map(([side, name, Icon]) => (
                                        <Toggle
                                            key={side}
                                            label={name}
                                            on={picked.align === side || (side === 'left' && picked.align === 'start')}
                                            onClick={() => style('text-align', side)}
                                        >
                                            <Icon />
                                        </Toggle>
                                    ))}
                                </div>
                            </div>
                            <Pixels
                                label={t('Text size')}
                                value={picked.size}
                                onChange={(value) => style('font-size', value)}
                            />
                            <Color
                                label={t('Text color')}
                                value={hex(picked.color)}
                                brand={brand}
                                onChange={(value) => style('color', value)}
                            />
                        </section>
                        <section className="flex flex-col gap-3">
                            <h3 className="font-medium">{t('Shape')}</h3>
                            <Color
                                label={t('Background')}
                                value={hex(picked.background)}
                                brand={brand}
                                onChange={(value) => style('background-color', value)}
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
                        </section>
                    </fieldset>
                )}
                {(picked || comments.length > 0) && (
                    <section aria-label={t('Comments')} className="flex flex-col gap-3">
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

function Toggle({ label, on, ...props }: ComponentProps<'button'> & { label: string; on: boolean }) {
    return (
        <button
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={on}
            className={cn(
                'grid h-7 w-8 place-items-center rounded-md text-muted-foreground disabled:opacity-50 pointer-coarse:size-10 [&>svg]:size-4',
                on && 'bg-card text-foreground shadow-lift',
            )}
            {...props}
        />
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
            <span className="flex items-center gap-1.5 pointer-coarse:flex-wrap pointer-coarse:justify-end">
                {brand.map((color) => (
                    <button
                        key={color}
                        type="button"
                        aria-label={`${label} ${color}`}
                        className="size-6 rounded-full pointer-coarse:shrink-0 shadow-hairline pointer-coarse:size-10"
                        style={{ backgroundColor: color }}
                        onClick={() => onChange(color)}
                    />
                ))}
                <span className="text-xs text-muted-foreground uppercase tabular-nums">{value.slice(1)}</span>
                <input
                    type="color"
                    aria-label={label}
                    value={value}
                    className="size-7 pointer-coarse:size-10 pointer-coarse:shrink-0 cursor-pointer appearance-none overflow-hidden rounded-md bg-transparent shadow-hairline [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0"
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
