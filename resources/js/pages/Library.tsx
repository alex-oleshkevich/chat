import { Head, Link, router } from '@inertiajs/react';
import { EllipsisIcon, LibraryIcon, PencilIcon, SearchIcon, StarIcon, Trash2Icon, UploadIcon } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { Bar, Title } from '@/components/app-layout';
import { DropArea, FilePicker, type PickerHandle } from '@/components/chat/attachments';
import { PictureDialog } from '@/components/chat/produced';
import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ARTIFACT_ICONS, FILE_ICONS, size } from '@/lib/files';
import { reason, send, upload } from '@/lib/http';
import { tellStarred } from '@/lib/starred';
import { shortDate, t } from '@/lib/i18n';
import type { ArtifactKind, FileCard, FileKind } from '@/types';
import { cn } from 'cn';

interface Item {
    uid: string;
    name: string;
    kind: FileKind | ArtifactKind;
    is_artifact: boolean;
    starred: boolean;
    width: number | null;
    height: number | null;
    bytes: number;
    start: string | null;
    chat_uid: string | null;
    chat_title: string | null;
    updated_at: number;
}

interface LibraryProps {
    items: Item[];
    has_more: boolean;
    q: string;
    kind: string;
    starred: boolean;
    page: number;
}

export default function Library({ items, has_more, q, kind, starred, page }: LibraryProps) {
    const [busy, setBusy] = useState(false);
    const [shown, setShown] = useState<Item>();
    const [renaming, setRenaming] = useState<Item>();
    const picker = useRef<PickerHandle>(null);
    const timer = useRef(0);
    const Icon = starred ? StarIcon : LibraryIcon;
    const kinds = {
        '': t('All'),
        image: t('Pictures'),
        video: t('Video'),
        audio: t('Sound'),
        document: t('Documents'),
        artifact: t('Artifacts'),
    };

    function look(patch: Partial<Pick<LibraryProps, 'q' | 'kind' | 'starred' | 'page'>>) {
        router.get('/library', { q, kind, starred, page: 0, ...patch }, { preserveState: true, replace: true });
    }

    async function add(files: FileList) {
        setBusy(true);
        const results = await Promise.allSettled([...files].map((file) => upload(file)));
        for (const result of results) {
            if (result.status === 'rejected') {
                toast.error(reason(result.reason));
            }
        }
        setBusy(false);
        router.reload();
    }

    const address = (item: Item) => `/${item.is_artifact ? 'artifacts' : 'files'}/${item.uid}`;

    async function change(work: Promise<unknown>) {
        try {
            await work;
            router.reload();

            return true;
        } catch (error) {
            toast.error(reason(error));

            return false;
        }
    }

    async function remove(item: Item) {
        if (await change(send('DELETE', address(item)))) {
            toast(t('Deleted.'), {
                action: { label: t('Undo'), onClick: () => void change(send('POST', `${address(item)}/restore`)) },
            });
        }
    }

    function rename(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const name = (new FormData(event.currentTarget).get('name') as string).trim();
        if (renaming && name) {
            void change(send('PATCH', address(renaming), renaming.is_artifact ? { title: name } : { name }));
        }
        setRenaming(undefined);
    }

    async function star(item: Item) {
        await send('PATCH', address(item), { starred: !item.starred });
        if (!item.starred) {
            tellStarred();
        }
        router.reload({ only: ['items'] });
    }

    return (
        <>
            <Head title={starred ? t('Favorites') : t('Library')} />
            <Bar>
                <Title>{starred ? t('Favorites') : t('Library')}</Title>
                <Button variant="outline" size="sm" disabled={busy} onClick={() => picker.current?.open()}>
                    {busy ? <Spinner /> : <UploadIcon />}
                    {t('Upload')}
                </Button>
            </Bar>
            <FilePicker ref={picker} onPick={add} />
            <DropArea onDrop={add} />
            <div className="flex flex-wrap items-center gap-3 px-4 pb-4 md:px-6">
                <label className="relative w-full max-w-80">
                    <SearchIcon className="absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                        type="search"
                        defaultValue={q}
                        aria-label={t('Search by name, description and text')}
                        placeholder={t('Search by name, description and text')}
                        className="ps-9"
                        onChange={(event) => {
                            const text = event.target.value;
                            clearTimeout(timer.current);
                            timer.current = window.setTimeout(() => look({ q: text }), 250);
                        }}
                    />
                </label>
                <Segments label={t('Kind')} value={kind} options={kinds} onChange={(next) => look({ kind: next })} />
                <Button
                    variant={starred ? 'secondary' : 'outline'}
                    size="sm"
                    aria-pressed={starred}
                    className="md:ms-auto"
                    onClick={() => look({ starred: !starred })}
                >
                    <StarIcon className={starred ? 'fill-current' : undefined} />
                    {t('Favorites')}
                </Button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-6">
                {items.length === 0 ? (
                    <div className="mx-auto mt-[12dvh] flex max-w-sm flex-col items-center gap-3 text-center">
                        <Icon className="size-8 text-muted-foreground" />
                        <h2 className="text-lg font-semibold tracking-tight">
                            {q || kind
                                ? t('Nothing found')
                                : starred
                                  ? t('No favorites yet')
                                  : t('Everything you make is kept here')}
                        </h2>
                        <p className="text-muted-foreground">
                            {starred
                                ? t('Put a star on anything in the library or on a page, and it will be here.')
                                : t('Pictures, documents, tables and pages from chats, and the files you add.')}
                        </p>
                    </div>
                ) : (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,210px),1fr))] gap-x-5 gap-y-6">
                        {items.map((item) => (
                            <Card
                                key={item.uid}
                                item={item}
                                onStar={() => star(item)}
                                onRename={() => setRenaming(item)}
                                onRemove={() => remove(item)}
                                onOpen={item.kind === 'image' ? () => setShown(item) : undefined}
                            />
                        ))}
                    </div>
                )}
                {(page > 0 || has_more) && (
                    <div className="mt-8 flex justify-center gap-2">
                        <Button variant="outline" disabled={page === 0} onClick={() => look({ page: page - 1 })}>
                            {t('Newer')}
                        </Button>
                        <Button variant="outline" disabled={!has_more} onClick={() => look({ page: page + 1 })}>
                            {t('Older')}
                        </Button>
                    </div>
                )}
            </div>
            {shown && <PictureDialog file={shown as unknown as FileCard} onClose={() => setShown(undefined)} />}
            <Dialog open={renaming !== undefined} onOpenChange={(open) => !open && setRenaming(undefined)}>
                <DialogContent className="sm:max-w-sm">
                    <form className="flex flex-col gap-4" onSubmit={rename}>
                        <DialogHeader>
                            <DialogTitle>{t('Rename')}</DialogTitle>
                        </DialogHeader>
                        <Input
                            name="name"
                            defaultValue={renaming?.name}
                            maxLength={200}
                            aria-label={t('Name')}
                            autoFocus
                        />
                        <DialogFooter>
                            <Button type="submit">{t('Save')}</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}

interface CardProps {
    item: Item;
    onStar: () => void;
    onRename: () => void;
    onRemove: () => void;
    onOpen?: () => void;
}

function Card({ item, onStar, onRename, onRemove, onOpen }: CardProps) {
    const Icon = item.is_artifact ? ARTIFACT_ICONS[item.kind as ArtifactKind] : FILE_ICONS[item.kind as FileKind];
    const face =
        item.kind === 'image' ? (
            <img
                src={`/files/${item.uid}?small=true`}
                alt=""
                loading="lazy"
                decoding="async"
                className="size-full object-cover"
            />
        ) : item.kind === 'video' ? (
            <video src={`/files/${item.uid}#t=0.1`} preload="metadata" muted className="size-full object-cover" />
        ) : item.kind === 'page' || item.kind === 'drawing' ? (
            <iframe
                src={`/artifacts/${item.uid}/raw`}
                title={item.name}
                sandbox=""
                loading="lazy"
                tabIndex={-1}
                className="pointer-events-none size-[400%] origin-top-left scale-25 bg-white"
            />
        ) : item.kind === 'sheet' || item.kind === 'diagram' ? (
            <span className="grid size-full place-items-center text-muted-foreground">
                <Icon className="size-8" />
            </span>
        ) : (
            <span className="block size-full overflow-hidden wrap-anywhere p-4 text-start text-[13px] leading-relaxed whitespace-pre-line text-muted-foreground">
                {item.start ?? <Icon className="m-auto mt-8 size-8" />}
            </span>
        );
    const place = `/${item.is_artifact ? 'a' : item.kind === 'video' ? 'video' : item.kind === 'audio' ? 'sound' : 'files'}/${item.uid}`;
    const cover = 'block aspect-4/3 w-full overflow-hidden rounded-xl bg-muted shadow-hairline';

    return (
        <article className="group/card min-w-0 [contain-intrinsic-size:auto_220px] [content-visibility:auto]">
            {onOpen ? (
                <button type="button" aria-label={item.name} className={cover} onClick={onOpen}>
                    {face}
                </button>
            ) : item.is_artifact || item.kind === 'video' || item.kind === 'audio' ? (
                <Link href={place} aria-hidden tabIndex={-1} className={cover}>
                    {face}
                </Link>
            ) : (
                <a href={place} target="_blank" rel="noreferrer" aria-hidden tabIndex={-1} className={cover}>
                    {face}
                </a>
            )}
            <div className="mt-2 flex items-center gap-2">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <h2 className="min-w-0 flex-1 truncate font-medium">
                    {onOpen ? (
                        item.name
                    ) : (
                        <a href={place} className="block truncate leading-6 pointer-coarse:leading-11">
                            {item.name}
                        </a>
                    )}
                </h2>
                <button
                    type="button"
                    aria-label={item.starred ? t('Remove from favorites') : t('Add to favorites')}
                    aria-pressed={item.starred}
                    className={cn(
                        'grid size-6 place-items-center rounded-md text-muted-foreground pointer-coarse:size-10',
                        !item.starred &&
                            'opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 pointer-coarse:opacity-100',
                    )}
                    onClick={onStar}
                >
                    <StarIcon className={cn('size-3.5', item.starred && 'fill-current text-brand')} />
                </button>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        aria-label={t('More about :name', { name: item.name })}
                        className="grid size-6 place-items-center rounded-md text-muted-foreground pointer-coarse:size-10 opacity-0 group-focus-within/card:opacity-100 group-hover/card:opacity-100 data-popup-open:opacity-100 pointer-coarse:opacity-100"
                    >
                        <EllipsisIcon className="size-3.5" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                        <DropdownMenuItem onClick={onRename}>
                            <PencilIcon />
                            {t('Rename')}
                        </DropdownMenuItem>
                        <DropdownMenuItem variant="destructive" onClick={onRemove}>
                            <Trash2Icon />
                            {t('Delete')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            </div>
            <p className="truncate text-[13px] text-muted-foreground pointer-coarse:leading-10">
                {item.chat_uid ? (
                    <Link
                        href={`/c/${item.chat_uid}`}
                        className="hover:text-foreground hover:underline pointer-coarse:inline-block pointer-coarse:max-w-full pointer-coarse:min-w-10 pointer-coarse:truncate pointer-coarse:align-bottom"
                    >
                        {item.chat_title}
                    </Link>
                ) : (
                    size(item.bytes)
                )}
                , {shortDate(item.updated_at)}
            </p>
        </article>
    );
}
