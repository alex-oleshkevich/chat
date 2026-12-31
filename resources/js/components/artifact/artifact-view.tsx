import {
    CheckIcon,
    CodeXmlIcon,
    DownloadIcon,
    EllipsisIcon,
    EyeIcon,
    HistoryIcon,
    LockIcon,
    Maximize2Icon,
    MessageSquareIcon,
    MonitorIcon,
    PencilIcon,
    Share2Icon,
    SmartphoneIcon,
    SparklesIcon,
    StarIcon,
    TabletIcon,
    Trash2Icon,
    UsersIcon,
    GlobeIcon,
    XIcon,
    type LucideIcon,
} from 'lucide-react';
import { Link, router } from '@inertiajs/react';
import {
    lazy,
    Suspense,
    useEffect,
    useEffectEvent,
    useImperativeHandle,
    useRef,
    useState,
    type MouseEvent,
    type ReactNode,
    type Ref,
} from 'react';
import { toast } from 'sonner';

import { ArtifactBody, printOf } from '@/components/artifact/body';
import type { CodeHandle } from '@/components/artifact/code-editor';
import { pictureOf } from '@/components/artifact/diagram';
import { PageEditor, type EditorHandle } from '@/components/artifact/editor';
import { Confirm } from '@/components/confirm';
import { CopyLink } from '@/components/copy-link';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { Unsaved, unlessUnsaved } from '@/components/unsaved';
import { count, hasFormulas, type Book } from '@/lib/formulas';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import { keepFile } from '@/lib/keep-file';
import { tellStarred } from '@/lib/starred';
import type { Artifact, ArtifactKind, OpenedArtifact, Pointed } from '@/types';
import { cn } from 'cn';

const CodeEditor = lazy(() => import('@/components/artifact/code-editor'));

export interface ArtifactHandle {
    /** Keeps what was changed by hand. Tells if it is kept. */
    settle: () => Promise<boolean>;
    letGo: () => void;
}

interface ArtifactViewProps {
    uid: string;
    /** Grows when the chat makes a new version, so the view reads it again. */
    newest?: number;
    initial?: OpenedArtifact;
    editing?: boolean;
    hideTitle?: boolean;
    /** The way out. With it the view takes the whole screen, and without it the view is a panel beside the chat. */
    lead?: ReactNode;
    /** The chat stands to the left of the view and shares its rows. */
    beside?: boolean;
    /** The model works on it now, so hands are off. */
    busy?: boolean;
    onWhole?: (editing: boolean) => void;
    onClose?: () => void;
    onAsk?: (text: string) => void;
    onPoint?: (pointed?: Pointed) => void;
    onUnsaved?: (unsaved: boolean) => void;
    ref?: Ref<ArtifactHandle>;
}

type Mode = 'look' | 'edit' | 'code';

const FORMATS: Record<ArtifactKind, Record<string, string>> = {
    page: { pdf: 'PDF', html: 'HTML' },
    document: { pdf: 'PDF', docx: 'Word', md: 'Markdown' },
    sheet: { xlsx: 'Excel' },
    drawing: { svg: 'SVG' },
    diagram: { png: 'PNG', mmd: 'Mermaid' },
    code: { txt: '' },
};

type Screen = 'computer' | 'tablet' | 'phone';

const SCREENS: Record<Screen, { icon: LucideIcon; name: () => string; frame: string }> = {
    computer: { icon: MonitorIcon, name: () => t('On a computer'), frame: '' },
    tablet: { icon: TabletIcon, name: () => t('On a tablet'), frame: 'mx-auto max-w-[768px]' },
    phone: { icon: SmartphoneIcon, name: () => t('On a phone'), frame: 'mx-auto max-w-[390px]' },
};

export function ArtifactView({
    uid,
    newest = 0,
    initial,
    editing = false,
    hideTitle = false,
    lead,
    beside = false,
    busy = false,
    onWhole,
    onClose,
    onAsk,
    onPoint,
    onUnsaved,
    ref,
}: ArtifactViewProps) {
    const whole = lead !== undefined;
    const Name = whole ? 'h1' : 'h2';
    const base = `/artifacts/${uid}`;
    const [opened, setOpened] = useState(initial);
    const [version, setVersion] = useState<number>();
    const [mode, setMode] = useState<Mode>(whole && editing ? 'edit' : 'look');
    /** The changed text of the work, from its source or from the cells of a table. */
    const [code, setCode] = useState<string>();
    const [removing, setRemoving] = useState(false);
    const [screen, setScreen] = useState<Screen>('computer');
    const [readings, setReadings] = useState(0);
    const [touched, setTouched] = useState(false);
    const [saving, setSaving] = useState(false);
    /** A version made while the person was changing this one by hand. */
    const [later, setLater] = useState<OpenedArtifact>();
    const [part, setPart] = useState<Omit<Pointed, 'artifact' | 'title'>>();
    const [tools, setTools] = useState<HTMLElement | null>(null);
    const paper = useRef<HTMLDivElement>(null);
    const editor = useRef<EditorHandle>(null);
    const source = useRef<CodeHandle>(null);
    const unsaved = mode === 'edit' ? touched : code !== undefined && code !== opened?.artifact.content;

    const [wasWhole, setWasWhole] = useState(whole);
    if (whole !== wasWhole) {
        setWasWhole(whole);
        setMode(whole && editing ? 'edit' : mode === 'edit' ? 'look' : mode);
        setPart(undefined);
    }

    useEffect(() => onUnsaved?.(unsaved), [onUnsaved, unsaved]);

    const title = opened?.artifact.title;
    useEffect(() => {
        if (title === undefined || (!part && !whole)) {
            onPoint?.();
        } else {
            onPoint?.({ artifact: uid, title, name: '', ...part });
        }
    }, [onPoint, uid, title, part, whole]);
    useEffect(() => () => onPoint?.(), [onPoint]);

    const points = onPoint !== undefined;
    useEffect(() => {
        if (mode !== 'look' || !points) {
            return;
        }
        const read = () => {
            const chosen = getSelection();
            const words = chosen?.toString().trim();
            if (words && paper.current?.contains(chosen!.anchorNode)) {
                setPart(quoted(words));
            }
        };
        document.addEventListener('selectionchange', read);

        return () => document.removeEventListener('selectionchange', read);
    }, [mode, points]);

    const take = useEffectEvent((next: OpenedArtifact) => {
        if (unsaved && next.artifact.number !== opened?.artifact.number) {
            return setLater(next);
        }
        setOpened(next);
        setLater(undefined);
    });
    useEffect(() => {
        const abort = new AbortController();
        send<OpenedArtifact>('GET', version ? `${base}?version=${version}` : base, undefined, abort.signal).then(
            take,
            (error: unknown) => !abort.signal.aborted && toast.error(reason(error)),
        );

        return () => abort.abort();
    }, [base, version, newest, readings]);

    useImperativeHandle(ref, () => ({
        settle: async () => {
            if (!unsaved) {
                return true;
            }

            return mode === 'edit'
                ? (editor.current?.save() ?? true)
                : change('POST', '/versions', { content: code, note: t('Edited by hand') });
        },
        letGo: () => {
            editor.current?.letGo();
            source.current?.letGo();
            getSelection()?.removeAllRanges();
            setPart(undefined);
        },
    }));

    if (!opened || opened.artifact.uid !== uid) {
        return (
            <div className={cn('flex h-full flex-col gap-4 p-4', beside && 'col-start-2 row-span-2')}>
                {lead && <div className="flex">{lead}</div>}
                <Skeleton className="flex-1" />
            </div>
        );
    }
    const { artifact, versions, comments, brand } = opened;
    const last = versions[0]?.number ?? artifact.number;
    const raw = `${base}/raw?version=${artifact.number}`;

    async function change(method: 'PATCH' | 'POST', path: string, body: object) {
        try {
            const next = await send<OpenedArtifact>(method, base + path, body);
            if (path === '' && unsaved) {
                const { access, token, starred } = next.artifact;
                setOpened({ ...opened!, artifact: { ...artifact, access, token, starred } });

                return true;
            }
            setOpened(next);
            setLater(undefined);
            setVersion(undefined);
            setCode(undefined);

            return true;
        } catch (error) {
            toast.error(reason(error));

            return false;
        }
    }

    async function save(content: string, note: string) {
        setSaving(true);
        const saved = await change('POST', '/versions', { content, note });
        setSaving(false);
        if (saved) {
            if (!beside) {
                turn('look');
            }
            toast(t('Saved as version :number.', { number: last + 1 }));
        }

        return saved;
    }

    function turn(next: Mode) {
        setMode(next);
        setPart(undefined);
        setCode(undefined);
        setTouched(false);
        if (later) {
            setOpened(later);
            setLater(undefined);
        }
    }

    function open(number?: number) {
        turn(mode);
        setVersion(number);
    }

    async function star() {
        if ((await change('PATCH', '', { starred: !artifact.starred })) && !artifact.starred) {
            tellStarred();
        }
    }

    function release(event: MouseEvent) {
        if (part && mode === 'look' && getSelection()?.isCollapsed && !(event.target as Element).closest('button')) {
            setPart(undefined);
        }
    }

    async function remove() {
        try {
            await send('DELETE', base);
            if (onClose) {
                onClose();
            } else {
                router.visit('/library');
            }
        } catch (error) {
            toast.error(reason(error));
        }
    }

    /** What only the page can make: the picture of a diagram and the results of formulas. */
    async function download(event: MouseEvent, format: string) {
        if (format !== 'png' && !(format === 'xlsx' && hasFormulas(JSON.parse(artifact.content) as Book))) {
            return;
        }
        event.preventDefault();
        try {
            const file =
                format === 'png'
                    ? await pictureOf(artifact.content)
                    : await send<Blob>('POST', `${base}/download`, {
                          version: artifact.number,
                          counted: await count(JSON.parse(artifact.content) as Book),
                      });
            keepFile(file, `${artifact.title}.${format}`);
        } catch (error) {
            toast.error(format === 'png' ? t('The picture did not open.') : reason(error));
        }
    }

    const ScreenIcon = SCREENS[screen].icon;
    const formats = Object.entries(FORMATS[artifact.kind]);
    const modes = [
        { item: 'look' as const, name: t('Preview'), Icon: EyeIcon },
        ...(whole && artifact.kind === 'page'
            ? [
                  artifact.mine
                      ? { item: 'edit' as const, name: t('Edit'), Icon: PencilIcon }
                      : { item: 'edit' as const, name: t('Comments'), Icon: MessageSquareIcon },
              ]
            : []),
        { item: 'code' as const, name: t('Source text'), Icon: CodeXmlIcon },
    ];

    return (
        <section
            aria-label={artifact.title}
            className={beside ? 'contents' : '@container flex h-full min-h-0 min-w-0 flex-col'}
        >
            <header
                className={cn(
                    'flex min-h-14 shrink-0 flex-wrap items-center gap-1.5 px-3 py-2 max-md:*:order-3',
                    whole && 'border-b bg-background',
                    beside && 'col-span-full row-start-1',
                )}
            >
                {lead && <div className="flex shrink-0 items-center gap-1.5 max-md:order-1!">{lead}</div>}
                {!hideTitle && (
                    <Name
                        className={cn(
                            'min-w-24 flex-1 truncate ps-1 text-[15px] font-semibold tracking-tight max-md:order-1!',
                            !whole && 'max-md:basis-[calc(100%-6.5rem)]',
                        )}
                    >
                        {artifact.title}
                    </Name>
                )}
                <div ref={setTools} className="flex items-center gap-1 empty:hidden" />
                <div role="group" aria-label={t('View')} className="flex rounded-[10px] bg-accent p-0.5">
                    {modes.map(({ item, name, Icon }) => (
                        <button
                            key={item}
                            type="button"
                            aria-label={name}
                            aria-pressed={mode === item}
                            className={cn(
                                'h-7 rounded-lg px-2.5 text-[13px] text-muted-foreground max-md:h-9 max-md:px-3 pointer-coarse:h-10!',
                                mode === item && 'bg-card font-medium text-foreground shadow-lift',
                            )}
                            onClick={() =>
                                item !== mode &&
                                unlessUnsaved(() => (item === 'edit' && onWhole ? onWhole(true) : turn(item)))
                            }
                        >
                            <Icon className="size-4 md:hidden" />
                            <span className="max-md:hidden">{name}</span>
                        </button>
                    ))}
                </div>
                {artifact.kind === 'page' && (
                    <>
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <IconButton label={t('Screen')} className="hidden md:inline-flex">
                                        <ScreenIcon />
                                    </IconButton>
                                }
                            />
                            <DropdownMenuContent align="end" className="w-48">
                                {(Object.keys(SCREENS) as Screen[]).map((item) => {
                                    const { icon: Icon, name } = SCREENS[item];

                                    return (
                                        <DropdownMenuItem key={item} onClick={() => setScreen(item)}>
                                            <Icon />
                                            <span className="flex-1">{name()}</span>
                                            {screen === item && <CheckIcon className="text-brand" />}
                                        </DropdownMenuItem>
                                    );
                                })}
                            </DropdownMenuContent>
                        </DropdownMenu>
                        {!whole && (
                            <Button
                                variant="ghost"
                                size="sm"
                                title={artifact.mine ? t('Edit') : t('Comments')}
                                onClick={() =>
                                    onWhole ? unlessUnsaved(() => onWhole(true)) : router.visit(`/a/${uid}?edit=true`)
                                }
                            >
                                {artifact.mine ? <PencilIcon /> : <MessageSquareIcon />}
                                <span className="max-md:sr-only @max-3xl:sr-only">
                                    {artifact.mine ? t('Edit') : t('Comments')}
                                </span>
                            </Button>
                        )}
                    </>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger
                        render={<Button variant="ghost" size="sm" className={unsaved ? 'max-md:hidden' : undefined} />}
                    >
                        <HistoryIcon />
                        {t('v:number', { number: artifact.number })}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="end"
                        className="max-h-[min(24rem,var(--available-height))] w-80 max-w-[calc(100vw-24px)]"
                    >
                        {versions.map((item) => (
                            <DropdownMenuItem key={item.number} onClick={() => unlessUnsaved(() => open(item.number))}>
                                <span className="w-7 shrink-0 font-medium tabular-nums">
                                    {t('v:number', { number: item.number })}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate">
                                        {item.note || (item.number === 1 ? t('First version') : t('Changed'))}
                                    </span>
                                    <span className="block truncate text-xs text-muted-foreground">
                                        {item.author}, {shortDate(item.created_at)}
                                    </span>
                                </span>
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
                {formats.length === 1 ? (
                    <IconButton
                        label={t('Download')}
                        nativeButton={false}
                        render={
                            <a
                                href={`${base}/download?format=${formats[0][0]}&version=${artifact.number}`}
                                download
                                onClick={(event) => download(event, formats[0][0])}
                            />
                        }
                    >
                        <DownloadIcon />
                    </IconButton>
                ) : (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <IconButton label={t('Download')}>
                                    <DownloadIcon />
                                </IconButton>
                            }
                        />
                        <DropdownMenuContent align="end" className="w-40">
                            {formats.map(([format, name]) => (
                                <DropdownMenuItem
                                    key={format}
                                    render={
                                        <a
                                            href={`${base}/download?format=${format}&version=${artifact.number}`}
                                            download
                                            onClick={(event) => download(event, format)}
                                        />
                                    }
                                >
                                    {name}
                                </DropdownMenuItem>
                            ))}
                            {artifact.kind === 'page' && (
                                <DropdownMenuItem render={<a href={printOf(raw)} target="_blank" rel="noreferrer" />}>
                                    {t('Print')}
                                </DropdownMenuItem>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
                {artifact.mine && <Share artifact={artifact} onChange={(access) => change('PATCH', '', { access })} />}
                {artifact.mine && (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <IconButton label={t('More')} className="max-md:order-2!">
                                    <EllipsisIcon />
                                </IconButton>
                            }
                        />
                        <DropdownMenuContent align="end" className="w-52">
                            <DropdownMenuItem onClick={star}>
                                <StarIcon className={artifact.starred ? 'fill-current' : undefined} />
                                {artifact.starred ? t('Remove from favorites') : t('Add to favorites')}
                            </DropdownMenuItem>
                            {artifact.kind === 'page' && onAsk && (
                                <DropdownMenuItem
                                    onClick={() =>
                                        onAsk(
                                            t(
                                                'Make three other looks for “:title”. Save each one on its own and leave this one as it is.',
                                                { title: artifact.title },
                                            ),
                                        )
                                    }
                                >
                                    <SparklesIcon />
                                    {t('Make three other looks')}
                                </DropdownMenuItem>
                            )}
                            {!whole && (
                                <DropdownMenuItem
                                    onClick={() => onWhole && unlessUnsaved(() => onWhole(false))}
                                    render={onWhole ? undefined : <Link href={`/a/${uid}`} />}
                                >
                                    <Maximize2Icon />
                                    {t('Open on the whole page')}
                                </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem variant="destructive" onClick={() => setRemoving(true)}>
                                <Trash2Icon />
                                {t('Delete')}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
                {onClose && !whole && (
                    <IconButton label={t('Close')} className="max-md:order-2!" onClick={() => unlessUnsaved(onClose)}>
                        <XIcon />
                    </IconButton>
                )}
            </header>
            <div
                className={cn(
                    'flex min-h-0 min-w-0 flex-1 flex-col',
                    whole && 'bg-canvas',
                    beside && 'col-start-2 row-start-2',
                )}
            >
                {artifact.number < last && (
                    <div className="m-3 mb-0 flex flex-wrap items-center gap-3 rounded-xl bg-attn-soft px-4 py-2">
                        <p className="flex-1">{t('This is an old version.')}</p>
                        <Button size="sm" variant="ghost" onClick={() => unlessUnsaved(() => open())}>
                            {t('To the newest')}
                        </Button>
                        {artifact.mine && (
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                    save(artifact.content, t('Back to version :number', { number: artifact.number }))
                                }
                            >
                                {t('Bring it back')}
                            </Button>
                        )}
                    </div>
                )}
                {later && (
                    <div className="m-3 mb-0 flex flex-wrap items-center gap-3 rounded-xl bg-attn-soft px-4 py-2">
                        <p role="status" className="flex-1">
                            {t('While you were editing, a new version was made. If you save, yours goes on top of it.')}
                        </p>
                        <Button size="sm" variant="outline" onClick={() => turn(mode)}>
                            {t('Drop mine and show it')}
                        </Button>
                    </div>
                )}
                {mode === 'look' && (
                    <div
                        ref={paper}
                        className={cn('flex min-h-0 flex-1 px-3 pb-3', whole && 'p-3 md:p-5')}
                        onClick={release}
                    >
                        <ArtifactBody
                            artifact={artifact}
                            raw={raw}
                            frameClass={SCREENS[screen].frame}
                            onChange={
                                artifact.mine && !busy && !saving
                                    ? (content) => {
                                          setCode(content);
                                          setPart(undefined);
                                      }
                                    : undefined
                            }
                            onSave={unsaved ? () => save(code!, t('Edited by hand')) : undefined}
                        />
                    </div>
                )}
                {mode === 'edit' && (
                    <PageEditor
                        ref={editor}
                        artifact={artifact}
                        comments={comments}
                        brand={brand}
                        raw={raw}
                        frameClass={SCREENS[screen].frame}
                        tools={tools}
                        withChat={beside}
                        busy={busy || saving}
                        onSave={(html) => save(html, t('Edited by hand'))}
                        onTouched={setTouched}
                        onPick={setPart}
                        onCancel={() => setReadings((count) => count + 1)}
                        onCommentsChange={() => setReadings((count) => count + 1)}
                    />
                )}
                {mode === 'code' && (
                    <div className={cn('flex min-h-0 flex-1 flex-col gap-2 px-3 pb-3', whole && 'p-3 md:p-5')}>
                        <Suspense fallback={<Skeleton className="flex-1" />}>
                            <CodeEditor
                                ref={source}
                                kind={artifact.kind}
                                title={artifact.title}
                                value={code ?? artifact.content}
                                readOnly={!artifact.mine || busy}
                                onChange={setCode}
                                onSelect={(chosen) =>
                                    setPart(
                                        chosen && {
                                            ...quoted(chosen.words),
                                            name:
                                                chosen.from === chosen.to
                                                    ? t('Line :number', { number: chosen.from })
                                                    : t('Lines :from–:to', { from: chosen.from, to: chosen.to }),
                                            place: `lines ${chosen.from}-${chosen.to}`,
                                        },
                                    )
                                }
                            />
                        </Suspense>
                        {code !== undefined && code !== artifact.content && (
                            <div className="flex justify-end gap-2">
                                <Button variant="ghost" onClick={() => setCode(undefined)}>
                                    {t('Cancel')}
                                </Button>
                                <Button disabled={saving || busy} onClick={() => save(code, t('Edited by hand'))}>
                                    {t('Save')}
                                </Button>
                            </div>
                        )}
                    </div>
                )}
            </div>
            {!lead && <Unsaved unsaved={unsaved} />}
            <Confirm
                open={removing}
                title={t('Delete “:title”?', { title: artifact.title })}
                action={t('Delete')}
                onClose={() => setRemoving(false)}
                onConfirm={remove}
            >
                {t('All its versions disappear and shared links stop working.')}
            </Confirm>
        </section>
    );
}

const MOST_WORDS = 4000;

function quoted(words: string) {
    return { name: `“${words.slice(0, 120)}”`, words: words.slice(0, MOST_WORDS) };
}

const ACCESS = {
    private: { icon: LockIcon, name: () => t('Only me') },
    workspace: { icon: UsersIcon, name: () => t('Everyone in the workspace') },
    link: { icon: GlobeIcon, name: () => t('Anyone with the link') },
};

function Share({ artifact, onChange }: { artifact: Artifact; onChange: (access: Artifact['access']) => void }) {
    const link =
        artifact.access === 'link'
            ? `${location.origin}/s/${artifact.token}`
            : artifact.access === 'workspace'
              ? `${location.origin}/a/${artifact.uid}`
              : null;

    return (
        <Popover>
            <PopoverTrigger render={<Button size="sm" title={t('Share')} />}>
                <Share2Icon />
                <span className={cn('max-md:sr-only', artifact.kind === 'page' && '@max-3xl:sr-only')}>
                    {t('Share')}
                </span>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-80 max-w-[calc(100vw-24px)] gap-3">
                <div role="radiogroup" aria-label={t('Who can open it')} className="flex flex-col">
                    {(Object.keys(ACCESS) as Artifact['access'][]).map((access) => {
                        const { icon: Icon, name } = ACCESS[access];

                        return (
                            <button
                                key={access}
                                type="button"
                                role="radio"
                                aria-checked={artifact.access === access}
                                className={cn(
                                    'flex h-10 items-center gap-3 rounded-lg px-2.5 text-start hover:bg-accent',
                                    artifact.access === access && 'bg-brand-soft font-medium text-brand',
                                )}
                                onClick={() => onChange(access)}
                            >
                                <Icon className="size-4" />
                                {name()}
                            </button>
                        );
                    })}
                </div>
                {link && <CopyLink link={link}>{t('People see the newest version. The chat stays private.')}</CopyLink>}
            </PopoverContent>
        </Popover>
    );
}
