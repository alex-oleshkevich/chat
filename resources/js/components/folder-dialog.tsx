import { Form, router } from '@inertiajs/react';
import { useState } from 'react';

import { Confirm } from '@/components/confirm';
import { FormField } from '@/components/form-field';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { t } from '@/lib/i18n';
import type { Folder } from '@/types';

interface FolderDialogProps {
    folder: Folder | 'new' | undefined;
    onClose: () => void;
}

export function FolderDialog({ folder, onClose }: FolderDialogProps) {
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
