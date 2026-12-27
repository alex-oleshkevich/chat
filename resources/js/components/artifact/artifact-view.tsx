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
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { ArtifactBody } from '@/components/artifact/body';
import { PageEditor } from '@/components/artifact/editor';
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
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import type { Artifact, ArtifactKind, OpenedArtifact } from '@/types';
import { cn } from 'cn';

interface ArtifactViewProps {
    uid: string;
    /** Grows when the chat makes a new version, so the view reads it again. */
    newest?: number;
    initial?: OpenedArtifact;
    editing?: boolean;
    onClose?: () => void;
    onAsk?: (text: string) => void;
    onUnsaved?: (unsaved: boolean) => void;
}

const FORMATS: Record<ArtifactKind, Record<string, string>> = {
    page: { html: 'HTML' },
    document: { pdf: 'PDF', docx: 'Word', md: 'Markdown' },
    sheet: { xlsx: 'Excel' },
    drawing: { svg: 'SVG' },
    diagram: { mmd: 'Mermaid' },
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
    onClose,
    onAsk,
    onUnsaved,
}: ArtifactViewProps) {
    const base = `/artifacts/${uid}`;
    const [opened, setOpened] = useState(initial);
    const [version, setVersion] = useState<number>();
    const [mode, setMode] = useState<'look' | 'code' | 'edit'>(editing ? 'edit' : 'look');
    const [code, setCode] = useState<string>();
    const [removing, setRemoving] = useState(false);
    const [screen, setScreen] = useState<Screen>('computer');
    const [readings, setReadings] = useState(0);
    const [touched, setTouched] = useState(false);
    const unsaved = mode === 'edit' ? touched : code !== undefined && code !== opened?.artifact.content;

    useEffect(() => onUnsaved?.(unsaved), [onUnsaved, unsaved]);

    useEffect(() => {
        const abort = new AbortController();
        send<OpenedArtifact>('GET', version ? `${base}?version=${version}` : base, undefined, abort.signal).then(
            (next) => {
                setOpened(next);
                setCode(undefined);
            },
            (error: unknown) => !abort.signal.aborted && toast.error(reason(error)),
        );

        return () => abort.abort();
    }, [base, version, newest, readings]);

    if (!opened || opened.artifact.uid !== uid) {
        return <Skeleton className="m-4 h-full" />;
    }
    const { artifact, versions, comments, brand } = opened;
    const last = versions[0]?.number ?? artifact.number;
    const raw = `${base}/raw?version=${artifact.number}`;

    async function change(method: 'PATCH' | 'POST', path: string, body: object) {
        try {
            setOpened(await send<OpenedArtifact>(method, base + path, body));
            setVersion(undefined);
            setCode(undefined);

            return true;
        } catch (error) {
            toast.error(reason(error));

            return false;
        }
    }

    async function save(content: string, note: string) {
        if (await change('POST', '/versions', { content, note })) {
            setMode('look');
            toast(t('Saved as version :number.', { number: last + 1 }));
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

    const ScreenIcon = SCREENS[screen].icon;
    const formats = Object.entries(FORMATS[artifact.kind]);

    return (
        <section aria-label={artifact.title} className="flex h-full min-h-0 min-w-0 flex-col">
            <header className="flex min-h-14 shrink-0 flex-wrap items-center gap-1.5 px-3 py-2 max-md:*:order-3">
                <h2 className="min-w-24 flex-1 truncate max-md:order-1! max-md:basis-[calc(100%-6.5rem)] ps-1 text-[15px] font-semibold tracking-tight">
                    {artifact.title}
                </h2>
                <div role="group" aria-label={t('View')} className="flex rounded-[10px] bg-accent p-0.5">
                    {[
                        { item: 'look' as const, name: t('Preview'), Icon: EyeIcon },
                        { item: 'code' as const, name: t('Source text'), Icon: CodeXmlIcon },
                    ].map(({ item, name, Icon }) => (
                        <button
                            key={item}
                            type="button"
                            aria-label={name}
                            aria-pressed={mode === item}
                            className={cn(
                                'h-7 rounded-lg px-2.5 text-[13px] text-muted-foreground max-md:h-9 max-md:px-3',
                                mode === item && 'bg-card font-medium text-foreground shadow-lift',
                            )}
                            onClick={() => setMode(item)}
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
                        <Button
                            variant="ghost"
                            size="sm"
                            aria-pressed={mode === 'edit'}
                            className={mode === 'edit' ? 'bg-brand-soft text-brand' : undefined}
                            // Beside the chat there is too little room for a page and its tools.
                            onClick={() =>
                                onClose
                                    ? router.visit(`/a/${uid}?edit=true`)
                                    : setMode(mode === 'edit' ? 'look' : 'edit')
                            }
                        >
                            {artifact.mine ? <PencilIcon /> : <MessageSquareIcon />}
                            <span className="max-md:sr-only">{artifact.mine ? t('Edit') : t('Comments')}</span>
                        </Button>
                    </>
                )}
                <DropdownMenu>
                    <DropdownMenuTrigger render={<Button variant="ghost" size="sm" />}>
                        <HistoryIcon />
                        {t('v:number', { number: artifact.number })}
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="max-h-96 w-80 max-w-[calc(100vw-24px)]">
                        {versions.map((item) => (
                            <DropdownMenuItem key={item.number} onClick={() => setVersion(item.number)}>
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
                            <a href={`${base}/download?format=${formats[0][0]}&version=${artifact.number}`} download />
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
                                        />
                                    }
                                >
                                    {name}
                                </DropdownMenuItem>
                            ))}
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
                            <DropdownMenuItem onClick={() => change('PATCH', '', { starred: !artifact.starred })}>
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
                            {onClose && (
                                <DropdownMenuItem render={<Link href={`/a/${uid}`} />}>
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
                {onClose && (
                    <IconButton label={t('Close')} className="max-md:order-2!" onClick={onClose}>
                        <XIcon />
                    </IconButton>
                )}
            </header>
            {artifact.number < last && (
                <div className="mx-3 mb-2 flex flex-wrap items-center gap-3 rounded-xl bg-muted px-4 py-2">
                    <p className="flex-1">{t('This is an old version.')}</p>
                    <Button size="sm" variant="ghost" onClick={() => setVersion(undefined)}>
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
            <div className="flex min-h-0 flex-1 px-3 pb-3">
                {mode === 'look' && (
                    <ArtifactBody
                        artifact={artifact}
                        raw={raw}
                        frameClass={SCREENS[screen].frame}
                        onChange={artifact.mine ? (content) => save(content, t('Edited by hand')) : undefined}
                    />
                )}
                {mode === 'edit' && (
                    <PageEditor
                        artifact={artifact}
                        comments={comments}
                        brand={brand}
                        raw={raw}
                        frameClass={SCREENS[screen].frame}
                        onSave={(html) => save(html, t('Edited by hand'))}
                        onTouched={setTouched}
                        onCancel={() => setMode('look')}
                        onCommentsChange={() => setReadings((count) => count + 1)}
                    />
                )}
                {mode === 'code' && (
                    <div className="flex size-full flex-col gap-2">
                        <textarea
                            aria-label={t('Source text')}
                            spellCheck={false}
                            readOnly={!artifact.mine}
                            className="min-h-0 w-full flex-1 resize-none rounded-xl bg-muted p-4 font-mono text-[13px] leading-relaxed outline-none"
                            value={code ?? artifact.content}
                            onChange={(event) => setCode(event.target.value)}
                        />
                        {code !== undefined && code !== artifact.content && (
                            <div className="flex justify-end gap-2">
                                <Button variant="ghost" onClick={() => setCode(undefined)}>
                                    {t('Cancel')}
                                </Button>
                                <Button onClick={() => save(code, t('Edited by hand'))}>{t('Save')}</Button>
                            </div>
                        )}
                    </div>
                )}
            </div>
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
            <PopoverTrigger render={<Button size="sm" />}>
                <Share2Icon />
                <span className="max-md:sr-only">{t('Share')}</span>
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
