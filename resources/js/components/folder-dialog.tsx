import { Form, router } from '@inertiajs/react';
import { FileTextIcon, PlusIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { FilePicker, type PickerHandle } from '@/components/chat/attachments';
import { Confirm } from '@/components/confirm';
import { FormField } from '@/components/form-field';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { reason, send, upload } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { FileCard, Folder } from '@/types';

interface FolderDialogProps {
    folder: Folder | 'new' | undefined;
    /** The chat that goes into the new folder. */
    chatUid?: string;
    onClose: () => void;
}

export function FolderDialog({ folder, chatUid, onClose }: FolderDialogProps) {
    const [removing, setRemoving] = useState(false);
    const existing = folder === 'new' ? undefined : folder;

    return (
        <>
            <Dialog open={folder !== undefined} onOpenChange={(next) => !next && onClose()}>
                <DialogContent>
                    <Form
                        method={existing ? 'put' : 'post'}
                        action={existing ? `/folders/${existing.id}` : '/folders'}
                        className="flex flex-col gap-5"
                        transform={(data) => (existing || !chatUid ? data : { ...data, chat: chatUid })}
                        onSuccess={onClose}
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
                                    {existing && <Knowledge folderId={existing.id} />}
                                </FieldGroup>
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
                </DialogContent>
            </Dialog>
            <Confirm
                open={removing}
                title={t('Delete the folder?')}
                action={t('Delete')}
                onClose={() => setRemoving(false)}
                onConfirm={() => existing && router.delete(`/folders/${existing.id}`, { onSuccess: onClose })}
            >
                {t('The chats stay, only the folder and its rules go away.')}
            </Confirm>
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
