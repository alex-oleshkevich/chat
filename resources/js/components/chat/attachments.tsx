import { useEffect, useEffectEvent, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { TriangleAlertIcon, UploadIcon, XIcon } from 'lucide-react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { Spinner } from '@/components/ui/spinner';
import { FILE_ICONS, size } from '@/lib/files';
import { reason, upload } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { FileCard } from '@/types';

const MOST_FILES = 20;

interface Pending {
    key: number;
    name: string;
    preview?: string;
}

/** Files of one question: chosen, dropped or pasted, uploaded at once and sent by their numbers. */
export function useAttachments(initial: FileCard[]) {
    const [files, setFiles] = useState(initial);
    const [pending, setPending] = useState<Pending[]>([]);
    const next = useRef(0);

    async function add(list: Iterable<File>) {
        const chosen = [...list].slice(0, MOST_FILES - files.length - pending.length);
        await Promise.all(
            chosen.map(async (file) => {
                const key = next.current++;
                const preview = file.type.startsWith('image/') ? URL.createObjectURL(file) : undefined;
                setPending((known) => [...known, { key, name: file.name, preview }]);
                try {
                    const card = await upload(file, undefined, true);
                    setFiles((known) => [...known, card]);
                } catch (error) {
                    toast.error(`${file.name}: ${reason(error)}`);
                } finally {
                    setPending((known) => known.filter((item) => item.key !== key));
                    if (preview) {
                        URL.revokeObjectURL(preview);
                    }
                }
            }),
        );
    }

    return {
        files,
        pending,
        add,
        set: setFiles,
        remove: (uid: string) => setFiles((known) => known.filter((file) => file.uid !== uid)),
    };
}

export type Attachments = ReturnType<typeof useAttachments>;

export function AttachmentTray({ files, pending, remove }: Attachments) {
    if (files.length === 0 && pending.length === 0) {
        return null;
    }

    return (
        <ul aria-label={t('Files')} className="flex flex-wrap gap-2 pe-1.5">
            {files.map((file) => (
                <li key={file.uid} className="relative">
                    <FileChip file={file} />
                    <IconButton
                        type="button"
                        label={t('Remove :name', { name: file.name })}
                        size="icon-xs"
                        variant="secondary"
                        className="absolute -end-1.5 -top-1.5 rounded-full shadow-lift"
                        onClick={() => remove(file.uid)}
                    >
                        <XIcon />
                    </IconButton>
                </li>
            ))}
            {pending.map((file) => (
                <li
                    key={file.key}
                    className="flex h-13 max-w-56 items-center gap-2.5 rounded-xl bg-muted px-3 text-[13px] text-muted-foreground"
                >
                    {file.preview ? (
                        <img src={file.preview} alt="" className="size-8 rounded-md object-cover opacity-60" />
                    ) : (
                        <Spinner />
                    )}
                    <span className="truncate">{file.name}</span>
                    {file.preview && <Spinner />}
                </li>
            ))}
        </ul>
    );
}

function pagesOf(file: FileCard, part: string) {
    return file.note
        ?.split(';')
        .find((item) => item.startsWith(`${part}:`))
        ?.slice(part.length + 1);
}

/** Pictures and scanned pages: a model without eyes gets nothing from them. */
export function needsEyes(file: FileCard) {
    return file.kind === 'image' || pagesOf(file, 'pages_as_pictures') !== undefined;
}

export function FileChip({ file }: { file: FileCard }) {
    const Icon = FILE_ICONS[file.kind];
    const unread = pagesOf(file, 'pages_without_text');
    if (file.kind === 'image') {
        return (
            <img
                src={`/files/${file.uid}?small=true`}
                alt={file.name}
                className="h-13 max-w-28 min-w-13 rounded-xl bg-muted object-cover"
            />
        );
    }

    return (
        <span className="flex h-13 max-w-64 items-center gap-2.5 rounded-xl border bg-card py-2 ps-2 pe-3.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
                <Icon className="size-4" />
            </span>
            <span className="min-w-0">
                <span className="block truncate text-[13px] leading-tight font-medium">{file.name}</span>
                <span className="block truncate text-xs text-muted-foreground">
                    {file.note === 'no_text' ? (
                        <span className="text-attn">{t('The text could not be read')}</span>
                    ) : unread ? (
                        <span className="text-attn">
                            {t('Pages without text: :pages', { pages: unread.replaceAll(',', ', ') })}
                        </span>
                    ) : (
                        size(file.bytes)
                    )}
                </span>
            </span>
        </span>
    );
}

export interface PickerHandle {
    open: () => void;
}

export function FilePicker({ onPick, ref }: { onPick: (files: FileList) => void; ref: Ref<PickerHandle> }) {
    const input = useRef<HTMLInputElement>(null);
    useImperativeHandle(ref, () => ({ open: () => input.current?.click() }));

    return (
        <input
            ref={input}
            type="file"
            multiple
            hidden
            onChange={(event) => {
                if (event.target.files) {
                    onPick(event.target.files);
                }
                event.target.value = '';
            }}
        />
    );
}

/** Anywhere on the page a file may be dropped, and a big target says so. */
export function DropArea({ onDrop }: { onDrop: (files: FileList) => void }) {
    const [over, setOver] = useState(false);
    const drop = useEffectEvent(onDrop);

    useEffect(() => {
        let depth = 0;
        const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files');
        const listeners = {
            dragenter: (event: DragEvent) => {
                if (carriesFiles(event)) {
                    depth++;
                    setOver(true);
                }
            },
            dragleave: () => {
                depth = Math.max(0, depth - 1);
                if (depth === 0) {
                    setOver(false);
                }
            },
            dragover: (event: DragEvent) => {
                if (carriesFiles(event)) {
                    event.preventDefault();
                }
            },
            drop: (event: DragEvent) => {
                depth = 0;
                setOver(false);
                if (event.dataTransfer?.files.length) {
                    event.preventDefault();
                    drop(event.dataTransfer.files);
                }
            },
        };
        const names = Object.keys(listeners) as (keyof typeof listeners)[];
        names.forEach((name) => addEventListener(name, listeners[name]));

        return () => names.forEach((name) => removeEventListener(name, listeners[name]));
    }, []);

    return over ? (
        <div className="pointer-events-none fixed inset-0 z-50 grid place-items-center bg-background/85">
            <p className="flex items-center gap-3 text-xl font-semibold tracking-tight">
                <UploadIcon className="text-brand" />
                {t('Drop the files here')}
            </p>
        </div>
    ) : null;
}

export function BlindWarning() {
    return (
        <p className="flex items-center gap-2 pe-1.5 text-[13px] text-attn">
            <TriangleAlertIcon className="size-4 shrink-0" />
            {t('This model cannot see pictures. Choose another one.')}
        </p>
    );
}
