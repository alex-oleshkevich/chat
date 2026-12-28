import { Form, router } from '@inertiajs/react';
import { FileTextIcon, PlusIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { FilePicker, type PickerHandle } from '@/components/chat/attachments';
import type { MenuChat } from '@/components/chat/chat-menu';
import { Confirm } from '@/components/confirm';
import { FormField } from '@/components/form-field';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { tellMoved } from '@/lib/chat-actions';
import { reason, send, upload } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { FileCard, Folder, FolderMemory } from '@/types';

interface FolderDialogProps {
    folder: Folder | 'new' | undefined;
    /** The chat that goes into the new folder. */
    moving?: MenuChat;
    onClose: () => void;
}

export function FolderDialog({ folder, moving, onClose }: FolderDialogProps) {
    return (
        <Dialog open={folder !== undefined} onOpenChange={(next) => !next && onClose()}>
            <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
                {folder && (
                    <FolderForm existing={folder === 'new' ? undefined : folder} moving={moving} onClose={onClose} />
                )}
            </DialogContent>
        </Dialog>
    );
}

interface FolderFormProps {
    existing: Folder | undefined;
    moving: MenuChat | undefined;
    onClose: () => void;
}

function FolderForm({ existing, moving, onClose }: FolderFormProps) {
    const [removing, setRemoving] = useState(false);
    const [memory, setMemory] = useState<FolderMemory>();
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
            >
                {({ errors, processing }) => (
                    <>
                        <DialogHeader>
                            <DialogTitle>{existing ? t('Folder') : t('New folder')}</DialogTitle>
                        </DialogHeader>
                        <FieldGroup>
                            <FormField
                                name="name"
                                label={t('Name')}
                                defaultValue={existing?.name}
                                maxLength={80}
                                required
                                error={errors.name}
                            />
                            <Field>
                                <FieldLabel htmlFor="instructions">{t('Rules for answers')}</FieldLabel>
                                <Textarea
                                    id="instructions"
                                    name="instructions"
                                    aria-describedby="instructions-hint"
                                    className="max-h-60"
                                    rows={4}
                                    maxLength={20_000}
                                    defaultValue={existing?.instructions}
                                    placeholder={t('For example: answer briefly and in a friendly tone')}
                                />
                                <FieldDescription id="instructions-hint">
                                    {t('Every chat in this folder follows them.')}
                                </FieldDescription>
                            </Field>
                            {memory && <MemoryFields memory={memory} onChange={setMemory} error={errors.memory} />}
                            {existing && <Knowledge folderId={existing.id} />}
                        </FieldGroup>
                        {!existing && (
                            <p className="text-sm text-muted-foreground">
                                {t(
                                    'The folder will have a memory of its own. What is learned in its chats stays in them.',
                                )}
                            </p>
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
                {t(
                    'Its rules and memory will be deleted. The chats, files and tasks stay with you, and answers in other chats still do not look into them.',
                )}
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
            <Field data-invalid={error ? true : undefined}>
                <FieldLabel htmlFor="memory">{t('Memory of the folder')}</FieldLabel>
                <Textarea
                    id="memory"
                    dir="auto"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? 'memory-hint memory-error' : 'memory-hint'}
                    className="max-h-60"
                    rows={4}
                    maxLength={20_000}
                    placeholder={t('For example: the client pays within 14 days')}
                    value={memory.text}
                    onChange={(event) => onChange({ ...memory, text: event.target.value })}
                />
                {error && <FieldError id="memory-error">{error}</FieldError>}
                <FieldDescription id="memory-hint">
                    {t(
                        'Ask to remember something in a chat of this folder, and it is added here. Other folders and chats do not see it.',
                    )}
                </FieldDescription>
            </Field>
            <Field orientation="horizontal">
                <FieldContent>
                    <FieldLabel htmlFor="sees-common">{t('Use the memory for all chats too')}</FieldLabel>
                    <FieldDescription id="sees-common-hint">
                        {t('Answers here also know what you keep in the settings. Nothing goes back there.')}
                    </FieldDescription>
                </FieldContent>
                <Switch
                    id="sees-common"
                    aria-describedby="sees-common-hint"
                    checked={memory.sees_common}
                    onCheckedChange={(on) => onChange({ ...memory, sees_common: on })}
                />
            </Field>
        </>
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
        <section aria-label={t('Files for answers')} className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{t('Files for answers')}</h3>
            {files && files.length > 0 && (
                <ul className="max-h-48 overflow-y-auto">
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
            <p className="text-sm text-muted-foreground">
                {t('Price lists, contracts, rules. Answers in this folder look there and name the file.')}
            </p>
        </section>
    );
}
