import 'react-image-crop/dist/ReactCrop.css';

import { Head, Link, router } from '@inertiajs/react';
import {
    BrushIcon,
    CropIcon,
    DownloadIcon,
    EraserIcon,
    FlipHorizontal2Icon,
    ImageIcon,
    MaximizeIcon,
    RotateCwIcon,
    SlidersHorizontalIcon,
    TypeIcon,
    UndoIcon,
    type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { centerCrop, makeAspectCrop, ReactCrop, type PercentCrop } from 'react-image-crop';
import { toast } from 'sonner';

import { Bar, Title } from '@/components/app-layout';
import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { reason, send, upload } from '@/lib/http';
import { t } from '@/lib/i18n';
import { AS_IS, brush, mask, outcome, paint, toFile, whole, type Look, type Stroke } from '@/lib/photo';
import type { FileCard } from '@/types';
import { cn } from 'cn';

interface PhotoProps {
    photo: FileCard;
    versions: { uid: string; name: string; prompt: string | null }[];
    draws: boolean;
}

type Tool = 'crop' | 'color' | 'size' | 'text' | 'erase' | 'words' | 'background';

const PREVIEW_SIDE = 1400;
const FULL: PercentCrop = { unit: '%', x: 0, y: 0, width: 100, height: 100 };

export default function PhotoPage(props: PhotoProps) {
    return <Editor key={props.photo.uid} {...props} />;
}

function Editor({ photo, versions, draws }: PhotoProps) {
    const [tool, setTool] = useState<Tool>('crop');
    const [look, setLook] = useState(AS_IS);
    const [ratio, setRatio] = useState<number>();
    const [image, setImage] = useState<HTMLImageElement>();
    const [strokes, setStrokes] = useState<Stroke[]>([]);
    const [size, setSize] = useState(6);
    const [words, setWords] = useState('');
    const [busy, setBusy] = useState(false);
    const [before, setBefore] = useState(false);

    useEffect(() => {
        const loading = new Image();
        loading.onload = () => setImage(loading);
        loading.onerror = () => toast.error(t('The picture did not open.'));
        loading.src = `/files/${photo.uid}`;
    }, [photo.uid]);

    const change = (patch: Partial<Look>) => setLook((known) => ({ ...known, ...patch }));
    const touched = JSON.stringify(look) !== JSON.stringify(AS_IS);
    const smart = tool === 'erase' || tool === 'words' || tool === 'background';
    const brushes = tool === 'erase' || tool === 'words';

    async function keep() {
        const canvas = document.createElement('canvas');
        paint(canvas, image!, look);

        return upload(await toFile(canvas, photo.name, photo.mime), photo.uid);
    }

    async function run(work: () => Promise<FileCard>) {
        setBusy(true);
        try {
            const made = await work();
            router.visit(`/photo/${made.uid}`, { preserveScroll: true });
        } catch (error) {
            toast.error(reason(error));
            setBusy(false);
        }
    }

    const handle = {
        save: () => run(keep),
        ask: () =>
            run(async () => {
                const from = touched ? await keep() : photo;
                const form = new FormData();
                form.set('change', tool);
                form.set('words', words);
                if (brushes && strokes.length > 0) {
                    form.set('place', await mask(strokes, outcome(image!, look)));
                }

                return send<FileCard>('POST', `/photo/${from.uid}`, form);
            }),
        ratio: (next: number | undefined) => {
            setRatio(next);
            const { width, height } = whole(image!, look);
            change({
                crop: next
                    ? centerCrop(makeAspectCrop({ unit: '%', width: 100 }, next, width, height), width, height)
                    : undefined,
            });
        },
        turn: () => {
            setRatio(undefined);
            setStrokes([]);
            change({ turns: (look.turns + 1) % 4, crop: undefined });
        },
        reset: () => {
            setLook(AS_IS);
            setRatio(undefined);
            setStrokes([]);
        },
    };

    const tools: [Tool, string, LucideIcon][] = [
        ['crop', t('Crop'), CropIcon],
        ['color', t('Color'), SlidersHorizontalIcon],
        ['size', t('Size'), MaximizeIcon],
        ['text', t('Text'), TypeIcon],
        ['erase', t('Erase'), EraserIcon],
        ['words', t('Change'), BrushIcon],
        ['background', t('Background'), ImageIcon],
    ];
    const ready = tool === 'erase' ? strokes.length > 0 : words.trim() !== '';

    return (
        <>
            <Head title={photo.name} />
            <Bar>
                <Title>
                    <Link href="/library" className="font-normal text-muted-foreground hover:text-foreground">
                        {t('Library')}
                    </Link>
                    <span className="mx-2 font-normal text-muted-foreground">/</span>
                    {photo.name}
                </Title>
                {versions.length > 1 && (
                    <Button variant="outline" size="sm" aria-pressed={before} onClick={() => setBefore(!before)}>
                        {before ? t('After') : t('Before')}
                    </Button>
                )}
                <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<a href={`/files/${photo.uid}?download=true`} download />}
                >
                    <DownloadIcon />
                    <span className="max-sm:sr-only">{t('Download')}</span>
                </Button>
            </Bar>
            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
                <div
                    role="group"
                    aria-label={t('Tools')}
                    className="flex shrink-0 gap-1 overflow-x-auto px-3 pb-2 lg:w-26 lg:flex-col lg:py-1"
                >
                    {tools
                        .filter((_, index) => draws || index < 4)
                        .map(([name, title, Icon], index) => (
                            <button
                                key={name}
                                type="button"
                                aria-pressed={tool === name}
                                className={cn(
                                    'flex w-20 shrink-0 flex-col items-center gap-1.5 rounded-xl py-2.5 text-[13px] text-muted-foreground hover:bg-hover',
                                    tool === name && 'bg-accent font-medium text-foreground',
                                    index === 4 && 'lg:mt-4',
                                )}
                                onClick={() => setTool(name)}
                            >
                                <Icon className="size-5" />
                                {title}
                            </button>
                        ))}
                </div>
                <div className="flex min-h-[45dvh] min-w-0 flex-1 flex-col lg:min-h-0">
                    <div className="relative mx-3 min-h-0 flex-1 rounded-2xl bg-muted lg:mx-0">
                        {before ? (
                            <img
                                src={`/files/${versions[0].uid}`}
                                alt={t('The original')}
                                className="absolute inset-0 size-full object-contain p-4"
                            />
                        ) : image ? (
                            <Stage
                                image={image}
                                look={look}
                                cropping={tool === 'crop'}
                                ratio={ratio}
                                onCrop={(crop) => change({ crop })}
                                strokes={brushes ? strokes : undefined}
                                size={size}
                                onStroke={(stroke) => setStrokes((known) => [...known, stroke])}
                                label={photo.name}
                            />
                        ) : (
                            <>
                                <img
                                    src={`/files/${photo.uid}?small=true`}
                                    alt={photo.name}
                                    className="absolute inset-0 size-full object-contain p-4 opacity-60"
                                />
                                <Spinner className="absolute inset-0 m-auto" />
                            </>
                        )}
                        {busy && (
                            <div
                                role="status"
                                className="absolute inset-0 grid place-items-center rounded-2xl bg-background/70"
                            >
                                <span className="flex items-center gap-2 font-medium">
                                    <Spinner />
                                    {smart ? t('Working on the picture, up to a minute') : t('Saving')}
                                </span>
                            </div>
                        )}
                    </div>
                    <Versions versions={versions} open={photo.uid} />
                </div>
                <aside className="flex shrink-0 flex-col gap-6 overflow-y-auto p-5 lg:w-76">
                    {tool === 'crop' && image && (
                        <CropTools
                            look={look}
                            ratio={ratio}
                            change={change}
                            onRatio={handle.ratio}
                            onTurn={handle.turn}
                        />
                    )}
                    {tool === 'color' && <ColorTools look={look} change={change} />}
                    {tool === 'size' && image && <SizeTools image={image} look={look} change={change} />}
                    {tool === 'text' && <TextTools look={look} change={change} />}
                    {brushes && (
                        <Part
                            title={tool === 'erase' ? t('Erase') : t('Change')}
                            about={
                                tool === 'erase'
                                    ? t('Paint over what must go. Everything else stays dot for dot.')
                                    : t(
                                          'Paint over a place and say what must be there. Without paint the whole picture changes.',
                                      )
                            }
                        >
                            <Range label={t('Brush')} value={size} min={1} max={25} unit="%" onChange={setSize} />
                            <Button
                                variant="outline"
                                size="sm"
                                className="self-start"
                                disabled={strokes.length === 0}
                                onClick={() => setStrokes(strokes.slice(0, -1))}
                            >
                                <UndoIcon />
                                {t('Undo the stroke')}
                            </Button>
                        </Part>
                    )}
                    {tool === 'background' && (
                        <Part title={t('Background')} about={t('The subject stays, everything behind it changes.')}>
                            <div className="flex flex-wrap gap-2">
                                {[
                                    t('Plain white, soft shadow'),
                                    t('The same, but blurred'),
                                    t('Light wooden table'),
                                    t('Evening city'),
                                ].map((idea) => (
                                    <Button
                                        key={idea}
                                        variant={words === idea ? 'secondary' : 'outline'}
                                        size="sm"
                                        aria-pressed={words === idea}
                                        onClick={() => setWords(idea)}
                                    >
                                        {idea}
                                    </Button>
                                ))}
                            </div>
                        </Part>
                    )}
                    {(tool === 'words' || tool === 'background') && (
                        <Textarea
                            dir="auto"
                            aria-label={t('What must be there')}
                            placeholder={
                                tool === 'words'
                                    ? t('For example: blue glaze like on the plates')
                                    : t('Or in your words')
                            }
                            maxLength={2000}
                            value={words}
                            onChange={(event) => setWords(event.target.value)}
                        />
                    )}
                    <div className="mt-auto flex gap-2">
                        <Button
                            variant="outline"
                            className="flex-1"
                            disabled={busy || (!touched && strokes.length === 0)}
                            onClick={handle.reset}
                        >
                            {t('Reset')}
                        </Button>
                        {smart ? (
                            <Button className="flex-1" disabled={busy || !image || !ready} onClick={handle.ask}>
                                {tool === 'erase' ? t('Erase') : t('Change')}
                            </Button>
                        ) : (
                            <Button className="flex-1" disabled={busy || !image || !touched} onClick={handle.save}>
                                {t('Save')}
                            </Button>
                        )}
                    </div>
                </aside>
            </div>
        </>
    );
}

function Part({ title, about, children }: { title: string; about?: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-3">
            <div>
                <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
                {about && <p className="text-muted-foreground">{about}</p>}
            </div>
            {children}
        </section>
    );
}

interface RangeProps {
    label: string;
    value: number;
    min: number;
    max: number;
    step?: number;
    unit?: string;
    onChange: (value: number) => void;
}

function Range({ label, value, min, max, step = 1, unit = '', onChange }: RangeProps) {
    return (
        <label className="flex flex-col gap-1.5">
            <span className="flex justify-between">
                {label}
                <span className="text-muted-foreground tabular-nums">
                    {value}
                    {unit}
                </span>
            </span>
            <input
                type="range"
                className="h-6 w-full accent-brand"
                {...{ value, min, max, step }}
                onChange={(event) => onChange(Number(event.target.value))}
            />
        </label>
    );
}

interface ToolProps {
    look: Look;
    change: (patch: Partial<Look>) => void;
}

interface CropToolsProps extends ToolProps {
    ratio?: number;
    onRatio: (ratio: number | undefined) => void;
    onTurn: () => void;
}

function CropTools({ look, ratio, change, onRatio, onTurn }: CropToolsProps) {
    const shapes: [string, string, number | undefined][] = [
        [t('Any shape'), '', undefined],
        [t('Square'), '1:1', 1],
        [t('Post'), '4:5', 4 / 5],
        [t('Story'), '9:16', 9 / 16],
        [t('Photo card'), '3:2', 3 / 2],
        [t('Wide'), '16:9', 16 / 9],
        [t('Documents'), '35×45', 35 / 45],
    ];

    return (
        <Part title={t('Crop')}>
            <div role="group" aria-label={t('Shape')} className="grid gap-0.5 max-lg:grid-cols-2">
                {shapes.map(([name, numbers, value]) => (
                    <button
                        key={name}
                        type="button"
                        aria-pressed={ratio === value}
                        className={cn(
                            'flex h-9 items-center justify-between rounded-lg px-2.5 hover:bg-hover pointer-coarse:h-11',
                            ratio === value && 'bg-accent font-medium',
                        )}
                        onClick={() => onRatio(value)}
                    >
                        {name}
                        <span className="text-[13px] text-muted-foreground tabular-nums">{numbers}</span>
                    </button>
                ))}
            </div>
            <Range
                label={t('Tilt')}
                value={look.tilt}
                min={-20}
                max={20}
                step={0.5}
                unit="°"
                onChange={(tilt) => change({ tilt })}
            />
            <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={onTurn}>
                    <RotateCwIcon />
                    {t('Turn')}
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    aria-pressed={look.flip}
                    onClick={() => change({ flip: !look.flip })}
                >
                    <FlipHorizontal2Icon />
                    {t('Mirror')}
                </Button>
            </div>
        </Part>
    );
}

function ColorTools({ look, change }: ToolProps) {
    const range = { min: 0, max: 200, unit: '%' };

    return (
        <Part title={t('Color')}>
            <Range label={t('Light')} value={look.light} {...range} onChange={(light) => change({ light })} />
            <Range
                label={t('Contrast')}
                value={look.contrast}
                {...range}
                onChange={(contrast) => change({ contrast })}
            />
            <Range label={t('Saturation')} value={look.color} {...range} onChange={(color) => change({ color })} />
        </Part>
    );
}

function SizeTools({ image, look, change }: ToolProps & { image: HTMLImageElement }) {
    const own = outcome(image, { ...look, width: undefined });
    const now = outcome(image, look);
    const set = (width: number) =>
        change({ width: width > 0 && width !== own.width ? Math.min(width, 12_000) : undefined });

    return (
        <Part title={t('Size')} about={t('The sides change together.')}>
            <div className="grid grid-cols-2 gap-3">
                <label className="flex flex-col gap-1.5">
                    {t('Width')}
                    <Input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={now.width}
                        onChange={(event) => set(Number(event.target.value))}
                    />
                </label>
                <label className="flex flex-col gap-1.5">
                    {t('Height')}
                    <Input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        value={now.height}
                        onChange={(event) => set(Math.round((Number(event.target.value) * own.width) / own.height))}
                    />
                </label>
            </div>
            <div className="flex flex-wrap gap-2">
                {[100, 75, 50, 25].map((share) => (
                    <Button
                        key={share}
                        variant="outline"
                        size="sm"
                        onClick={() => set(Math.round((own.width * share) / 100))}
                    >
                        {share} %
                    </Button>
                ))}
            </div>
        </Part>
    );
}

function TextTools({ look, change }: ToolProps) {
    return (
        <Part title={t('Text')}>
            <Textarea
                dir="auto"
                aria-label={t('Words on the picture')}
                placeholder={t('Words on the picture')}
                maxLength={300}
                value={look.text}
                onChange={(event) => change({ text: event.target.value })}
            />
            <Range
                label={t('Letters')}
                value={look.textSize}
                min={3}
                max={30}
                onChange={(textSize) => change({ textSize })}
            />
            <Segments
                label={t('Place')}
                value={look.textPlace}
                options={{ top: t('Top'), middle: t('Middle'), bottom: t('Bottom') }}
                onChange={(textPlace) => change({ textPlace })}
            />
            <Segments
                label={t('Color of the letters')}
                value={look.textColor}
                options={{ white: t('White'), black: t('Black') }}
                onChange={(textColor) => change({ textColor })}
            />
        </Part>
    );
}

interface StageProps {
    image: HTMLImageElement;
    look: Look;
    cropping: boolean;
    ratio?: number;
    onCrop: (crop: PercentCrop) => void;
    strokes?: Stroke[];
    size: number;
    onStroke: (stroke: Stroke) => void;
    label: string;
}

function Stage({ image, look, cropping, ratio, onCrop, strokes, size, onStroke, label }: StageProps) {
    const box = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const [room, setRoom] = useState({ width: 0, height: 0 });
    const shape = cropping ? whole(image, look) : outcome(image, look);
    const scale = Math.min(room.width / shape.width, room.height / shape.height);
    const style = { width: shape.width * scale, height: shape.height * scale, maxWidth: 'none' };

    useLayoutEffect(() => {
        const watcher = new ResizeObserver(([entry]) => setRoom(entry.contentRect));
        watcher.observe(box.current!);

        return () => watcher.disconnect();
    }, []);

    useLayoutEffect(() => {
        const frame = requestAnimationFrame(() => {
            if (canvas.current) {
                paint(canvas.current, image, look, { most: PREVIEW_SIDE, uncropped: cropping });
            }
        });

        return () => cancelAnimationFrame(frame);
    }, [image, look, cropping]);

    const picture = <canvas ref={canvas} role="img" aria-label={label} style={style} className="block" />;

    return (
        <div ref={box} className="absolute inset-4 grid place-items-center">
            {cropping ? (
                <ReactCrop
                    key={look.turns}
                    crop={look.crop ?? FULL}
                    aspect={ratio}
                    minWidth={16}
                    minHeight={16}
                    ruleOfThirds
                    keepSelection
                    onChange={(_, crop) => onCrop(crop)}
                    style={{ maxWidth: 'none' }}
                >
                    {picture}
                </ReactCrop>
            ) : (
                <div className="relative" style={style}>
                    {picture}
                    {strokes && <Brush strokes={strokes} size={size} onStroke={onStroke} style={style} />}
                </div>
            )}
        </div>
    );
}

interface BrushProps {
    strokes: Stroke[];
    size: number;
    onStroke: (stroke: Stroke) => void;
    style: { width: number; height: number };
}

function Brush({ strokes, size, onStroke, style }: BrushProps) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const drawn = useRef<Stroke>(undefined);
    const width = Math.round(style.width);
    const height = Math.round(style.height);

    function draw(all: Stroke[]) {
        const context = canvas.current?.getContext('2d');
        if (context) {
            context.clearRect(0, 0, context.canvas.width, context.canvas.height);
            brush(context, all, getComputedStyle(context.canvas).color);
        }
    }

    useLayoutEffect(() => draw(strokes), [strokes, width, height]);

    const point = (event: { clientX: number; clientY: number }) => {
        const place = canvas.current!.getBoundingClientRect();

        return { x: (event.clientX - place.left) / place.width, y: (event.clientY - place.top) / place.height };
    };
    const handle = {
        down: (event: PointerEvent) => {
            canvas.current!.setPointerCapture(event.pointerId);
            drawn.current = { size: size / 100, points: [point(event)] };
            draw([...strokes, drawn.current]);
        },
        move: (event: PointerEvent) => {
            if (drawn.current) {
                drawn.current.points.push(...(event.nativeEvent.getCoalescedEvents?.() ?? [event]).map(point));
                draw([...strokes, drawn.current]);
            }
        },
        up: () => {
            if (drawn.current) {
                onStroke(drawn.current);
                drawn.current = undefined;
            }
        },
    };

    return (
        <canvas
            ref={canvas}
            width={width}
            height={height}
            aria-label={t('Paint here')}
            role="img"
            className="absolute inset-0 size-full cursor-crosshair touch-none text-brand opacity-55"
            onPointerDown={handle.down}
            onPointerMove={handle.move}
            onPointerUp={handle.up}
            onPointerCancel={handle.up}
        />
    );
}

function Versions({ versions, open }: { versions: PhotoProps['versions']; open: string }) {
    return (
        <div className="flex shrink-0 items-start gap-3 overflow-x-auto px-4 py-3.5 lg:px-1">
            {versions.map((version, index) => {
                const title = index === 0 ? t('Original') : t('version :number', { number: index + 1 });

                return (
                    <Link
                        key={version.uid}
                        href={`/photo/${version.uid}`}
                        preserveScroll
                        aria-current={version.uid === open}
                        title={version.prompt ?? undefined}
                        className="w-26 shrink-0 text-[13px] text-muted-foreground aria-[current=true]:font-medium aria-[current=true]:text-foreground"
                    >
                        <img
                            src={`/files/${version.uid}?small=true`}
                            alt=""
                            className={cn(
                                'mb-1.5 h-15 w-full rounded-lg bg-muted object-cover',
                                version.uid === open && 'outline-2 outline-offset-2 outline-brand',
                            )}
                        />
                        <span className="block truncate">{title}</span>
                        {version.prompt && <span className="block truncate font-normal">{version.prompt}</span>}
                    </Link>
                );
            })}
            {versions.length === 1 && (
                <p className="max-w-80 self-center text-[13px] text-muted-foreground">
                    {t('The original never changes. Every edit makes a new version, and you can go back to any.')}
                </p>
            )}
        </div>
    );
}
