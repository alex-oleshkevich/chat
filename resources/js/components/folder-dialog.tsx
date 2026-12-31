import { Form, router } from '@inertiajs/react';
import { FileTextIcon, PlusIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { toast } from 'sonner';

import { FilePicker, type PickerHandle } from '@/components/chat/attachments';
import type { MenuChat } from '@/components/chat/chat-menu';
import { Confirm } from '@/components/confirm';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldError } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { tellMoved } from '@/lib/chat-actions';
import { reason, send, upload } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { FileCard, Folder, FolderMemory } from '@/types';
import { cn } from 'cn';

interface FolderDialogProps {
    folder: Folder | 'new' | undefined;
    /** The chat that goes into the new folder. */
    moving?: MenuChat;
    onClose: () => void;
}

export function FolderDialog({ folder, moving, onClose }: FolderDialogProps) {
    return (
        <Dialog open={folder !== undefined} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="max-h-[min(100dvh-2rem,var(--tall))] overflow-y-auto sm:max-w-2xl">
                {folder && (
                    <FolderForm existing={folder === 'new' ? undefined : folder} moving={moving} onClose={onClose} />
                )}
            </DialogContent>
        </Dialog>
    );
}

/** One height for all tabs, so the window does not jump. */
const PANEL = 'flex h-72 flex-col gap-4 data-hidden:hidden';

interface FolderFormProps {
    existing: Folder | undefined;
    moving: MenuChat | undefined;
    onClose: () => void;
}

function FolderForm({ existing, moving, onClose }: FolderFormProps) {
    const [removing, setRemoving] = useState(false);
    const [memory, setMemory] = useState<FolderMemory>();
    const [tab, setTab] = useState('rules');
    const id = existing?.id;

    useEffect(() => {
        if (id === undefined) {
            return;
        }
        const abort = new AbortController();
        send<FolderMemory>('GET', `/folders/${id}/memory`, undefined, abort.signal).then(setMemory, (error) => {
            if (!abort.signal.aborted) {
                toast.error(reason(error));
            }
        });

        return () => abort.abort();
    }, [id]);

    function saved() {
        onClose();
        if (!existing && moving && moving.folder_id !== null) {
            tellMoved(moving);
        }
    }

    return (
        <>
            <Form
                method={existing ? 'put' : 'post'}
                action={existing ? `/folders/${existing.id}` : '/folders'}
                className="flex flex-col gap-5"
                transform={(data) => {
                    if (!existing) {
                        return moving ? { ...data, chat: moving.uid } : data;
                    }

                    // A memory that has not come yet is not sent, so it stays as it is.
                    return memory
                        ? {
                              ...data,
                              memory: memory.text,
                              sees_common: memory.sees_common,
                              memory_at: memory.updated_at,
                          }
                        : data;
                }}
                onSuccess={saved}
                onError={(errors) => errors.memory && setTab('memory')}
            >
                {({ errors, processing }) => (
                    <>
                        <DialogHeader>
                            <DialogTitle>{existing ? t('Folder') : t('New folder')}</DialogTitle>
                        </DialogHeader>
                        <Field data-invalid={errors.name ? true : undefined}>
                            <Input
                                name="name"
                                aria-label={t('Name')}
                                aria-invalid={errors.name ? true : undefined}
                                aria-describedby={errors.name && 'name-error'}
                                placeholder={t('Name')}
                                defaultValue={existing?.name}
                                maxLength={80}
                                required
                            />
                            {errors.name && <FieldError id="name-error">{errors.name}</FieldError>}
                        </Field>
                        {existing ? (
                            <Tabs value={tab} onValueChange={setTab}>
                                <TabsList>
                                    <TabsTrigger value="rules">{t('Rules')}</TabsTrigger>
                                    <TabsTrigger value="memory">{t('Memory')}</TabsTrigger>
                                    <TabsTrigger value="files">{t('Files')}</TabsTrigger>
                                </TabsList>
                                {/* The form sends the rules from any tab. */}
                                <TabsContent value="rules" keepMounted className={PANEL}>
                                    <Rules defaultValue={existing.instructions} className="flex-1" />
                                </TabsContent>
                                <TabsContent value="memory" className={PANEL}>
                                    {memory && (
                                        <MemoryFields memory={memory} onChange={setMemory} error={errors.memory} />
                                    )}
                                </TabsContent>
                                <TabsContent value="files" keepMounted className={PANEL}>
                                    <Knowledge folderId={existing.id} />
                                </TabsContent>
                            </Tabs>
                        ) : (
                            <Rules placeholder={t('Rules for answers')} className="h-40" />
                        )}
                        <DialogFooter>
                            {existing && (
                                <Button
                                    type="button"
                                    variant="destructive"
                                    className="sm:me-auto"
                                    onClick={() => setRemoving(true)}
                                >
                                    {t('Delete')}
                                </Button>
                            )}
                            <Button type="submit" disabled={processing}>
                                {existing ? t('Save') : t('Create')}
                            </Button>
                        </DialogFooter>
                    </>
                )}
            </Form>
            <Confirm
                open={removing}
                title={t('Delete the folder?')}
                action={t('Delete')}
                onClose={() => setRemoving(false)}
                onConfirm={() =>
                    existing &&
                    router.delete(`/folders/${existing.id}`, {
                        onSuccess: onClose,
                        onError: (errors) => toast.error(errors.folder),
                    })
                }
            >
                {t('The rules and the memory go away. The chats, files and tasks stay.')}
            </Confirm>
        </>
    );
}

interface MemoryFieldsProps {
    memory: FolderMemory;
    onChange: (memory: FolderMemory) => void;
    error: string | undefined;
}

function MemoryFields({ memory, onChange, error }: MemoryFieldsProps) {
    return (
        <>
            <Textarea
                dir="auto"
                aria-label={t('Memory of the folder')}
                aria-invalid={error ? true : undefined}
                aria-describedby={error && 'memory-error'}
                className="field-sizing-fixed min-h-0 flex-1 resize-none"
                maxLength={20_000}
                value={memory.text}
                onChange={(event) => onChange({ ...memory, text: event.target.value })}
            />
            {error && <FieldError id="memory-error">{error}</FieldError>}
            <label className="flex items-center justify-between gap-4 pointer-coarse:min-h-11">
                {t('Use the memory for all chats too')}
                <Switch
                    checked={memory.sees_common}
                    onCheckedChange={(on) => onChange({ ...memory, sees_common: on })}
                />
            </label>
        </>
    );
}

function Rules({ className, ...props }: ComponentProps<typeof Textarea>) {
    return (
        <Textarea
            name="instructions"
            dir="auto"
            aria-label={t('Rules for answers')}
            className={cn('field-sizing-fixed min-h-0 resize-none', className)}
            maxLength={20_000}
            {...props}
        />
    );
}

/** The files that answers in this folder rest on. */
function Knowledge({ folderId }: { folderId: number }) {
    const url = `/folders/${folderId}/files`;
    const [files, setFiles] = useState<FileCard[]>();
    const [busy, setBusy] = useState(false);
    const picker = useRef<PickerHandle>(null);

    useEffect(() => {
        const abort = new AbortController();
        send<FileCard[]>('GET', url, undefined, abort.signal).then(setFiles, () => undefined);

        return () => abort.abort();
    }, [url]);

    async function add(chosen: FileList) {
        setBusy(true);
        for (const file of chosen) {
            try {
                const card = await upload(file);
                await send('PUT', `${url}/${card.uid}`);
                setFiles((known) => [...(known ?? []), card]);
            } catch (error) {
                toast.error(`${file.name}: ${reason(error)}`);
            }
        }
        setBusy(false);
    }

    async function remove(uid: string) {
        try {
            await send('DELETE', `${url}/${uid}`);
            setFiles((known) => known?.filter((file) => file.uid !== uid));
        } catch (error) {
            toast.error(reason(error));
        }
    }

    return (
        <>
            {files && files.length > 0 && (
                <ul className="min-h-0 overflow-y-auto">
                    {files.map((file) => (
                        <li key={file.uid} className="flex items-center gap-2">
                            <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">{file.name}</span>
                            <IconButton
                                type="button"
                                label={t('Remove :name', { name: file.name })}
                                onClick={() => remove(file.uid)}
                            >
                                <XIcon />
                            </IconButton>
                        </li>
                    ))}
                </ul>
            )}
            <FilePicker ref={picker} onPick={add} />
            <Button
                type="button"
                variant="outline"
                size="sm"
                className="self-start"
                disabled={busy}
                onClick={() => picker.current?.open()}
            >
                {busy ? <Spinner /> : <PlusIcon />}
                {t('Add files')}
            </Button>
        </>
    );
}
