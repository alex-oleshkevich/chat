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
    MinusIcon,
    PlusIcon,
    RotateCcwIcon,
    RotateCwIcon,
    ScanIcon,
    SlidersHorizontalIcon,
    SparklesIcon,
    TypeIcon,
    type LucideIcon,
} from 'lucide-react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { centerCrop, makeAspectCrop, ReactCrop, type PercentCrop } from 'react-image-crop';
import { toast } from 'sonner';

import { Back } from '@/components/back';
import { IconButton } from '@/components/icon-button';
import { Slider } from '@/components/slider';
import { Part, Rail, StepsBack, Studio } from '@/components/studio';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { reason, send, upload } from '@/lib/http';
import { t } from '@/lib/i18n';
import { AS_IS, brush, mask, outcome, paint, toFile, whole, type Look, type Stroke, type Tones } from '@/lib/photo';
import { useHistory } from '@/lib/use-history';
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

interface Work {
    look: Look;
    ratio?: number;
    strokes: Stroke[];
}

const UNTOUCHED: Work = { look: AS_IS, strokes: [] };

function Editor({ photo, versions, draws }: PhotoProps) {
    const [tool, setTool] = useState<Tool>('crop');
    const [busy, setBusy] = useState(false);
    const history = useHistory(() => UNTOUCHED, busy);
    const { look, ratio, strokes } = history.now;
    const [image, setImage] = useState<HTMLImageElement>();
    const [size, setSize] = useState(6);
    const [words, setWords] = useState('');
    const [before, setBefore] = useState(false);

    useEffect(() => {
        const loading = new Image();
        loading.onload = () => setImage(loading);
        loading.onerror = () => toast.error(t('The picture did not open.'));
        loading.src = `/files/${photo.uid}`;
    }, [photo.uid]);

    const change = (patch: Partial<Look>) =>
        history.change((now) => ({ ...now, look: { ...now.look, ...patch } }), Object.keys(patch).join());
    const recolored = JSON.stringify(look) !== JSON.stringify(AS_IS);
    const touched = recolored || strokes.length > 0;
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
                const from = recolored ? await keep() : photo;
                const form = new FormData();
                form.set('change', tool);
                form.set('words', words);
                if (brushes && strokes.length > 0) {
                    form.set('place', await mask(strokes, outcome(image!, look)));
                }

                return send<FileCard>('POST', `/photo/${from.uid}`, form);
            }),
        crop: (crop: PercentCrop) => change({ crop }),
        ratio: (next: number | undefined) => {
            const { width, height } = whole(image!, look);
            const crop =
                next && centerCrop(makeAspectCrop({ unit: '%', width: 100 }, next, width, height), width, height);
            history.change((now) => ({ ...now, ratio: next, look: { ...now.look, crop: crop || undefined } }));
        },
        turn: () =>
            history.change((now) => ({
                look: { ...now.look, turns: (now.look.turns + 1) % 4, crop: undefined },
                strokes: [],
            })),
        stroke: (stroke: Stroke) => history.change((now) => ({ ...now, strokes: [...now.strokes, stroke] })),
    };

    const own: [Tool, string, LucideIcon][] = [
        ['crop', t('Crop'), CropIcon],
        ['color', t('Color'), SlidersHorizontalIcon],
        ['size', t('Size'), MaximizeIcon],
        ['text', t('Text'), TypeIcon],
    ];
    const drawn: [Tool, string, LucideIcon][] = [
        ['erase', t('Erase'), EraserIcon],
        ['words', t('Change'), BrushIcon],
        ['background', t('Background'), ImageIcon],
    ];
    const ready = tool === 'erase' ? strokes.length > 0 : words.trim() !== '';

    return (
        <Studio
            title={photo.name}
            lead={<Back unsaved={touched && !busy} />}
            tools={
                <>
                    <StepsBack {...history} />
                    <Button
                        variant="ghost"
                        size="sm"
                        disabled={!touched || busy}
                        onClick={() => history.change(() => UNTOUCHED)}
                    >
                        <RotateCcwIcon className="hidden pointer-coarse:max-sm:block" />
                        <span className="pointer-coarse:max-sm:sr-only">{t('Reset')}</span>
                    </Button>
                </>
            }
            actions={
                <>
                    <Button
                        variant={before ? 'secondary' : 'ghost'}
                        size="sm"
                        aria-pressed={before}
                        disabled={versions.length === 1 && !recolored}
                        className="max-sm:hidden"
                        onClick={() => setBefore(!before)}
                    >
                        {before ? t('After') : t('Before')}
                    </Button>
                    <IconButton
                        label={t('Download')}
                        nativeButton={false}
                        render={<a href={`/files/${photo.uid}?download=true`} download />}
                    >
                        <DownloadIcon />
                    </IconButton>
                    <Button size="sm" disabled={busy || !image || !recolored} onClick={handle.save}>
                        {t('Save')}
                    </Button>
                </>
            }
            rail={<Rail value={tool} groups={draws ? [own, drawn] : [own]} onChange={setTool} />}
            dock={<Versions versions={versions} open={photo.uid} />}
            panel={
                <>
                    {tool === 'crop' && image && (
                        <CropTools
                            look={look}
                            ratio={ratio}
                            change={change}
                            onRatio={handle.ratio}
                            onTurn={handle.turn}
                        />
                    )}
                    {tool === 'color' && image && <ColorTools image={image} look={look} change={change} />}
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
                            <Slider label={t('Brush')} value={size} min={1} max={25} unit="%" onChange={setSize} />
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
                                        className="pointer-coarse:h-auto pointer-coarse:min-h-10 pointer-coarse:max-w-full pointer-coarse:py-1 pointer-coarse:whitespace-normal"
                                        onClick={() => setWords(idea)}
                                    >
                                        {idea}
                                    </Button>
                                ))}
                            </div>
                        </Part>
                    )}
                    {smart && (
                        <div className="flex flex-col gap-3 p-4">
                            {!(tool === 'erase') && (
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
                            <Button variant="brand" disabled={busy || !image || !ready} onClick={handle.ask}>
                                <SparklesIcon />
                                {tool === 'erase' ? t('Erase') : t('Change')}
                            </Button>
                        </div>
                    )}
                </>
            }
        >
            <Head title={photo.name} />
            {before ? (
                <img
                    src={`/files/${versions[0].uid}`}
                    alt={t('The original')}
                    className="absolute inset-0 size-full object-contain p-8"
                />
            ) : image ? (
                <Stage
                    image={image}
                    look={look}
                    cropping={tool === 'crop'}
                    ratio={ratio}
                    onCrop={handle.crop}
                    strokes={brushes ? strokes : undefined}
                    size={size}
                    onStroke={handle.stroke}
                    onText={tool === 'text' && look.text.trim() ? (textAt) => change({ textAt }) : undefined}
                    label={photo.name}
                />
            ) : (
                <>
                    <img
                        src={`/files/${photo.uid}?small=true`}
                        alt={photo.name}
                        className="absolute inset-0 size-full object-contain p-8 opacity-60"
                    />
                    <Spinner className="absolute inset-0 m-auto" />
                </>
            )}
            {busy && (
                <div role="status" className="absolute inset-0 grid place-items-center bg-background/70">
                    <span className="flex items-center gap-2 font-medium">
                        <Spinner />
                        {smart ? t('Working on the picture, up to a minute') : t('Saving')}
                    </span>
                </div>
            )}
        </Studio>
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
            <div role="group" aria-label={t('Shape')} className="grid grid-cols-3 gap-1.5">
                {shapes.map(([name, numbers, value]) => (
                    <button
                        key={name}
                        type="button"
                        aria-pressed={ratio === value}
                        className={cn(
                            'flex h-19 flex-col items-center justify-between rounded-lg p-2 text-xs text-muted-foreground shadow-hairline hover:bg-hover hover:text-foreground',
                            ratio === value &&
                                'bg-brand-soft font-medium text-brand shadow-none hover:bg-brand-soft hover:text-brand',
                        )}
                        onClick={() => onRatio(value)}
                    >
                        <span className="grid h-7 place-items-center">
                            <span
                                className={cn(
                                    'rounded-[3px] border-[1.5px] border-current',
                                    value === undefined && 'border-dashed',
                                )}
                                style={{
                                    width: 24 * Math.min(1, value ?? 1.2),
                                    height: 24 / Math.max(1, value ?? 1.2),
                                }}
                            />
                        </span>
                        <span className="max-w-full truncate">{name}</span>
                        <span className="sr-only">{numbers}</span>
                    </button>
                ))}
            </div>
            <Slider
                label={t('Tilt')}
                neutral={0}
                value={look.tilt}
                min={-20}
                max={20}
                step={0.5}
                unit="°"
                onChange={(tilt) => change({ tilt })}
            />
            <div className="flex gap-2 pointer-coarse:flex-wrap">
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

const looks: () => [string, Partial<Tones>][] = () => [
    [t('As it is'), {}],
    [t('Vivid'), { color: 135, contrast: 112 }],
    [t('Warm'), { warmth: 40, light: 104 }],
    [t('Cool'), { warmth: -35, contrast: 104 }],
    [t('Soft'), { contrast: 86, shadows: 35, color: 92 }],
    [t('Film'), { contrast: 94, shadows: 28, warmth: 18, color: 80 }],
    [t('Drama'), { contrast: 128, shadows: -25, highlights: -30, color: 88 }],
    [t('Black and white'), { color: 0, contrast: 112 }],
];

const { light, contrast, color, shadows, highlights, warmth } = AS_IS;
const NO_TONES: Tones = { light, contrast, color, shadows, highlights, warmth };

function ColorTools({ image, look, change }: ToolProps & { image: HTMLImageElement }) {
    const styles = useMemo(
        () =>
            looks().map(([name, tones]) => {
                const canvas = document.createElement('canvas');
                paint(canvas, image, { ...AS_IS, ...tones }, { most: 140 });

                return { name, tones: { ...NO_TONES, ...tones }, small: canvas.toDataURL('image/jpeg', 0.8) };
            }),
        [image],
    );
    const chosen = styles.find(({ tones }) =>
        Object.entries(tones).every(([name, value]) => look[name as keyof Tones] === value),
    );
    const around = { min: -100, max: 100, neutral: 0 };

    return (
        <>
            <Part title={t('Looks')}>
                <div
                    role="group"
                    aria-label={t('Looks')}
                    className="grid grid-cols-4 gap-2 pointer-coarse:@max-2xs:grid-cols-3"
                >
                    {styles.map((style) => (
                        <button
                            key={style.name}
                            type="button"
                            aria-pressed={style === chosen}
                            className={cn(
                                'flex min-w-0 flex-col gap-1 text-xs text-muted-foreground',
                                style === chosen && 'font-medium text-brand',
                            )}
                            onClick={() => change(style.tones)}
                        >
                            <img
                                src={style.small}
                                alt=""
                                className={cn(
                                    'aspect-square w-full rounded-lg object-cover',
                                    style === chosen && 'outline-2 outline-offset-2 outline-brand',
                                )}
                            />
                            <span className="truncate">{style.name}</span>
                        </button>
                    ))}
                </div>
            </Part>
            <Part title={t('Light')}>
                <Slider
                    label={t('Brightness')}
                    {...around}
                    value={look.light - 100}
                    onChange={(value) => change({ light: value + 100 })}
                />
                <Slider
                    label={t('Contrast')}
                    {...around}
                    value={look.contrast - 100}
                    onChange={(value) => change({ contrast: value + 100 })}
                />
                <Slider
                    label={t('Bright places')}
                    {...around}
                    value={look.highlights}
                    onChange={(value) => change({ highlights: value })}
                />
                <Slider
                    label={t('Shadows')}
                    {...around}
                    value={look.shadows}
                    onChange={(value) => change({ shadows: value })}
                />
            </Part>
            <Part title={t('Color')}>
                <Slider
                    label={t('Saturation')}
                    {...around}
                    value={look.color - 100}
                    onChange={(value) => change({ color: value + 100 })}
                />
                <Slider
                    label={t('Warmth')}
                    {...around}
                    value={look.warmth}
                    onChange={(value) => change({ warmth: value })}
                />
            </Part>
        </>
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
                    <Side value={now.width} onChange={set} />
                </label>
                <label className="flex flex-col gap-1.5">
                    {t('Height')}
                    <Side
                        value={now.height}
                        onChange={(height) => set(Math.round((height * own.width) / own.height))}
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

function Side({ value, onChange }: { value: number; onChange: (value: number) => void }) {
    // While it is typed the field may be empty, and the picture keeps its size.
    const [typed, setTyped] = useState<string>();

    return (
        <Input
            type="number"
            inputMode="numeric"
            min={1}
            value={typed ?? value}
            onChange={(event) => {
                setTyped(event.target.value);
                if (Number(event.target.value) >= 1) {
                    onChange(Number(event.target.value));
                }
            }}
            onBlur={() => setTyped(undefined)}
        />
    );
}

const LETTERS = ['#ffffff', '#18181c', '#f5c542', '#e5484d', '#2b59f5'];

function TextTools({ look, change }: ToolProps) {
    const places = [
        [t('Top'), 0],
        [t('Middle'), 0.5],
        [t('Bottom'), 1],
    ] as const;

    return (
        <Part title={t('Text')} about={t('Drag the words on the picture to their place.')}>
            <Textarea
                dir="auto"
                aria-label={t('Words on the picture')}
                placeholder={t('Words on the picture')}
                maxLength={300}
                value={look.text}
                onChange={(event) => change({ text: event.target.value })}
            />
            <Slider
                label={t('Letters')}
                value={look.textSize}
                min={3}
                max={30}
                onChange={(textSize) => change({ textSize })}
            />
            <div
                role="group"
                aria-label={t('Place')}
                className="grid grid-cols-3 gap-1.5 pointer-coarse:@max-2xs:grid-cols-1"
            >
                {places.map(([name, y]) => (
                    <Button key={name} variant="outline" size="sm" onClick={() => change({ textAt: { x: 0.5, y } })}>
                        {name}
                    </Button>
                ))}
            </div>
            <div
                role="group"
                aria-label={t('Color of the letters')}
                className="flex items-center gap-2 pointer-coarse:flex-wrap"
            >
                {LETTERS.map((color) => (
                    <button
                        key={color}
                        type="button"
                        aria-label={color}
                        aria-pressed={look.textColor === color}
                        className="size-7 rounded-full pointer-coarse:shrink-0 shadow-hairline outline-offset-2 pointer-coarse:size-10 aria-pressed:outline-2 aria-pressed:outline-brand"
                        style={{ backgroundColor: color }}
                        onClick={() => change({ textColor: color })}
                    />
                ))}
                <input
                    type="color"
                    aria-label={t('Color of the letters')}
                    value={look.textColor}
                    className="ms-auto h-7 w-10 pointer-coarse:shrink-0 cursor-pointer rounded-md bg-transparent pointer-coarse:h-10"
                    onChange={(event) => change({ textColor: event.target.value })}
                />
            </div>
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
    onText?: (at: Look['textAt']) => void;
    label: string;
}

const touch = matchMedia('(pointer: coarse)');
const MARGIN = touch.matches ? { x: 48, y: 40 } : { x: 64, y: 64 };
const MOST_ZOOM = 8;

function Stage({ image, look, cropping, ratio, onCrop, strokes, size, onStroke, onText, label }: StageProps) {
    const box = useRef<HTMLDivElement>(null);
    const canvas = useRef<HTMLCanvasElement>(null);
    const [room, setRoom] = useState({ width: 0, height: 0 });
    const shape = cropping ? whole(image, look) : outcome(image, look);
    const [zoom, setZoom] = useState(1);
    const fits = Math.max(0, Math.min((room.width - MARGIN.x) / shape.width, (room.height - MARGIN.y) / shape.height));
    const scale = fits * zoom;
    const closer = (by: number) => setZoom((known) => Math.max(1, Math.min(MOST_ZOOM, known * by)));
    const style = { width: shape.width * scale, height: shape.height * scale, maxWidth: 'none' };

    useLayoutEffect(() => {
        const node = box.current!;
        const watcher = new ResizeObserver(([entry]) => setRoom(entry.contentRect));
        watcher.observe(node);
        const wheel = (event: WheelEvent) => {
            if (event.ctrlKey || event.metaKey) {
                event.preventDefault();
                closer(Math.exp(-event.deltaY / 300));
            }
        };
        node.addEventListener('wheel', wheel, { passive: false });

        return () => {
            watcher.disconnect();
            node.removeEventListener('wheel', wheel);
        };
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
        <>
            <div
                ref={box}
                // For a finger the buttons of the zoom stand below the picture, or they would lie over its corners.
                className={cn(
                    'absolute inset-0 grid overflow-auto [scrollbar-width:thin]',
                    touch.matches && 'bottom-14 @max-[5.5rem]:bottom-26',
                )}
            >
                <div className={cn('m-auto', touch.matches ? 'px-6 py-5' : 'p-8')}>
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
                            {onText && <Mover at={look.textAt} onMove={onText} />}
                        </div>
                    )}
                </div>
            </div>
            <p className="pointer-events-none absolute start-3 bottom-3 rounded-lg bg-card px-2.5 py-1 text-xs text-muted-foreground tabular-nums shadow-hairline pointer-coarse:@max-2xs:hidden">
                {outcome(image, look).width} × {outcome(image, look).height}
            </p>
            <div
                role="group"
                aria-label={t('Zoom')}
                className="absolute end-3 bottom-3 flex items-center rounded-lg bg-card p-0.5 shadow-lift pointer-coarse:@max-[9rem]:end-1 pointer-coarse:@max-[5.5rem]:flex-col"
            >
                <IconButton label={t('Farther')} size="icon-xs" disabled={zoom === 1} onClick={() => closer(1 / 1.4)}>
                    <MinusIcon />
                </IconButton>
                <span className="w-11 text-center text-xs tabular-nums pointer-coarse:@max-3xs:hidden">
                    {Math.round(scale * 100)}%
                </span>
                <IconButton
                    label={t('Closer')}
                    size="icon-xs"
                    disabled={zoom === MOST_ZOOM}
                    onClick={() => closer(1.4)}
                >
                    <PlusIcon />
                </IconButton>
                <IconButton
                    label={t('The whole picture')}
                    size="icon-xs"
                    className="pointer-coarse:@max-[9rem]:hidden"
                    onClick={() => setZoom(1)}
                >
                    <ScanIcon />
                </IconButton>
            </div>
        </>
    );
}

function Mover({ at, onMove }: { at: Look['textAt']; onMove: (at: Look['textAt']) => void }) {
    const grabbed = useRef<{ x: number; y: number }>(undefined);
    const share = (event: PointerEvent) => {
        const place = event.currentTarget.getBoundingClientRect();

        return { x: (event.clientX - place.left) / place.width, y: (event.clientY - place.top) / place.height };
    };
    const inside = (value: number) => Math.max(0, Math.min(1, value));

    return (
        <div
            className="absolute inset-0 cursor-move touch-none"
            onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                const point = share(event);
                grabbed.current = { x: at.x - point.x, y: at.y - point.y };
            }}
            onPointerMove={(event) => {
                if (grabbed.current) {
                    const point = share(event);
                    onMove({ x: inside(point.x + grabbed.current.x), y: inside(point.y + grabbed.current.y) });
                }
            }}
            onPointerUp={() => (grabbed.current = undefined)}
            onPointerCancel={() => (grabbed.current = undefined)}
        />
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
                const between = event.nativeEvent.getCoalescedEvents?.() ?? [];
                drawn.current.points.push(...(between.length > 0 ? between : [event]).map(point));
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
        <div className="flex items-start gap-3 overflow-x-auto px-4 py-3 [scrollbar-width:thin] low:py-1">
            {versions.map((version, index) => {
                const title = index === 0 ? t('Original') : t('version :number', { number: index + 1 });

                return (
                    <Link
                        key={version.uid}
                        href={`/photo/${version.uid}`}
                        preserveScroll
                        aria-current={version.uid === open}
                        title={version.prompt ?? undefined}
                        className="relative w-22 shrink-0 text-xs text-muted-foreground aria-[current=true]:font-medium aria-[current=true]:text-foreground"
                    >
                        <img
                            src={`/files/${version.uid}?small=true`}
                            alt=""
                            className={cn(
                                'mb-1 h-13 w-full rounded-lg bg-muted object-cover low:mb-0 low:h-10',
                                version.uid === open && 'outline-2 outline-offset-2 outline-brand',
                            )}
                        />
                        <span className="block truncate low:sr-only">{title}</span>
                        {version.prompt && (
                            <span className="block truncate font-normal low:sr-only">{version.prompt}</span>
                        )}
                    </Link>
                );
            })}
            {versions.length === 1 && (
                <p className="max-w-80 pointer-coarse:min-w-64 self-center text-[13px] text-muted-foreground low:hidden">
                    {t('The original never changes. Every edit makes a new version, and you can go back to any.')}
                </p>
            )}
        </div>
    );
}
