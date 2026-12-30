import {
    DownloadIcon,
    FileTextIcon,
    MessageSquarePlusIcon,
    PencilIcon,
    ScissorsIcon,
    VideoOffIcon,
} from 'lucide-react';
import { Link } from '@inertiajs/react';
import { useState } from 'react';

import { Sound } from '@/components/cards';
import { FileChip } from '@/components/chat/attachments';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { ARTIFACT_ICONS, artifactName } from '@/lib/files';
import { t } from '@/lib/i18n';
import type { ArtifactLink, FileCard, FileKind, Message } from '@/types';
import { cn } from 'cn';

const SHOWN: FileKind[] = ['image', 'video', 'audio'];

/** Tables and documents a program of the model has made. */
export function MadeFiles({ files }: { files: FileCard[] }) {
    const made = files.filter((file) => !SHOWN.includes(file.kind));

    return (
        made.length > 0 && (
            <div className="flex flex-wrap gap-2">
                {made.map((file) => (
                    <a
                        key={file.uid}
                        href={`/files/${file.uid}?download=true`}
                        download
                        title={t('Download :name', { name: file.name })}
                    >
                        <FileChip file={file} />
                    </a>
                ))}
            </div>
        )
    );
}

export function Pictures({ files: all }: { files: FileCard[] }) {
    const [shown, setShown] = useState<FileCard>();
    const files = all.filter((file) => SHOWN.includes(file.kind));
    if (files.length === 0) {
        return null;
    }

    return (
        <div
            className={cn(
                'grid gap-2',
                files.length > 1 && (files.length === 2 || files.length === 4 ? 'grid-cols-2' : 'grid-cols-3'),
            )}
        >
            {files.map((file) =>
                file.kind === 'image' ? (
                    <button key={file.uid} type="button" className="justify-self-start" onClick={() => setShown(file)}>
                        <img
                            src={`/files/${file.uid}?small=true`}
                            alt={file.name}
                            width={file.width ?? undefined}
                            height={file.height ?? undefined}
                            className="h-auto max-h-[60dvh] w-auto max-w-full rounded-2xl bg-muted"
                        />
                    </button>
                ) : file.kind === 'video' ? (
                    <div key={file.uid} className="flex flex-col items-start gap-2">
                        <video src={`/files/${file.uid}`} controls className="max-h-[60dvh] rounded-2xl" />
                        <Button
                            variant="outline"
                            size="sm"
                            nativeButton={false}
                            render={<Link href={`/video/${file.uid}`} />}
                        >
                            <ScissorsIcon />
                            {t('Cut or join')}
                        </Button>
                    </div>
                ) : file.kind === 'pdf' ? (
                    <PaperCard key={file.uid} file={file} />
                ) : (
                    <div key={file.uid} className="col-span-full">
                        <Sound
                            src={`/files/${file.uid}`}
                            name={file.name.replace(/\.\w+$/, '')}
                            edit={`/sound/${file.uid}`}
                        />
                    </div>
                ),
            )}
            {shown && <PictureDialog file={shown} onClose={() => setShown(undefined)} />}
        </div>
    );
}

function PaperCard({ file }: { file: FileCard }) {
    return (
        <div className="col-span-full flex w-full max-w-md min-w-0 items-center gap-3 rounded-2xl border bg-card p-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                <FileTextIcon className="size-5" />
            </span>
            <a
                href={`/files/${file.uid}`}
                target="_blank"
                rel="noreferrer"
                title={file.name}
                className="min-w-0 flex-1 truncate font-medium hover:underline pointer-coarse:leading-10"
            >
                {file.name}
            </a>
            <Button
                variant="outline"
                size="sm"
                nativeButton={false}
                render={<a href={`/files/${file.uid}?download=true`} download />}
            >
                <DownloadIcon />
                {t('Download')}
            </Button>
        </div>
    );
}

// Events written before an update of the site have no videos.
export function OrderedVideos({ videos = [] }: Partial<Pick<Message, 'videos'>>) {
    return videos.map((video) => (
        <div key={video.id} className="flex w-full max-w-md items-center gap-3 rounded-2xl border bg-card p-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent text-muted-foreground">
                {video.failed ? <VideoOffIcon className="size-5" /> : <Spinner className="size-5" />}
            </span>
            <span className="min-w-0 flex-1">
                <span className="block font-medium">
                    {video.failed ? t('The video did not work out') : t('The video is being made')}
                </span>
                <span className="block text-[13px] text-muted-foreground">
                    {video.failed
                        ? t('Ask for it again in other words.')
                        : t('It takes a few minutes. You can close the page, it will be here.')}
                </span>
            </span>
        </div>
    ));
}

export function PictureDialog({ file, onClose }: { file: FileCard; onClose: () => void }) {
    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="flex max-h-[min(94dvh,var(--tall))] w-auto max-w-(--widest) flex-col gap-3 p-3 sm:max-w-(--widest)">
                <DialogTitle className="truncate pe-10 text-sm">{file.name}</DialogTitle>
                <img
                    src={`/files/${file.uid}`}
                    alt={file.name}
                    width={file.width ?? undefined}
                    height={file.height ?? undefined}
                    style={{ backgroundImage: `url("/files/${file.uid}?small=true")` }}
                    className="h-auto min-h-0 flex-1 rounded-xl bg-muted bg-contain bg-center bg-no-repeat object-contain"
                />
                <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="outline" nativeButton={false} render={<Link href={`/?file=${file.uid}`} />}>
                        <MessageSquarePlusIcon />
                        {t('Ask about it')}
                    </Button>
                    <Button variant="outline" nativeButton={false} render={<Link href={`/photo/${file.uid}`} />}>
                        <PencilIcon />
                        {t('Edit')}
                    </Button>
                    <Button nativeButton={false} render={<a href={`/files/${file.uid}?download=true`} download />}>
                        <DownloadIcon />
                        {t('Download')}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}

export function ArtifactCards({ links, onOpen }: { links: ArtifactLink[]; onOpen: (link: ArtifactLink) => void }) {
    const newest = new Map(links.map((link) => [link.uid, link]));

    return [...newest.values()].map((link) => {
        const Icon = ARTIFACT_ICONS[link.kind];

        return (
            <button
                key={link.uid}
                type="button"
                className="flex w-full max-w-md items-center gap-3 rounded-2xl border bg-card p-3 text-start hover:bg-muted"
                onClick={() => onOpen(link)}
            >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand">
                    <Icon className="size-5" />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{link.title}</span>
                    <span className="block text-[13px] text-muted-foreground">
                        {artifactName(link.kind)}
                        {link.number > 1 && ` · ${t('version :number', { number: link.number })}`}
                    </span>
                </span>
                <span className="pe-1 text-[13px] font-medium text-brand">{t('Open')}</span>
            </button>
        );
    });
}
