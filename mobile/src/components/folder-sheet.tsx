import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDocumentAsync } from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { FileTextIcon, PlusIcon, XIcon } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { attempt } from '@/components/toast';
import { Button, Card, IconButton, Sheet, Txt } from '@/components/ui';
import { send, upload } from '@/lib/api';
import { t } from '@/lib/i18n';
import { FONTS, useColors } from '@/lib/theme';
import type { FileCard, Folder } from '@/types';

interface FolderSheetProps {
    folder: Folder | 'new';
    /** The chat that goes into the new folder. */
    chatUid?: string;
    onClose: () => void;
}

export function FolderSheet({ folder, chatUid, onClose }: FolderSheetProps) {
    const router = useRouter();
    const queries = useQueryClient();
    const existing = folder === 'new' ? undefined : folder;
    const [name, setName] = useState(existing?.name ?? '');
    const [instructions, setInstructions] = useState(existing?.instructions ?? '');
    const [removing, setRemoving] = useState(false);
    const [busy, setBusy] = useState(false);

    async function change(work: Promise<unknown>) {
        setBusy(true);
        const done = await attempt(work);
        setBusy(false);
        if (done) {
            void queries.invalidateQueries({ queryKey: ['chats'] });
            onClose();
        }
    }

    async function save() {
        const body = { name: name.trim(), instructions, chat: chatUid };
        if (existing) {
            return change(send('PUT', `/folders/${existing.id}`, body));
        }
        await change(
            send<{ id: number }>('POST', '/folders', body).then(async ({ id }) => {
                await queries.invalidateQueries({ queryKey: ['chats'] });
                if (!chatUid) {
                    router.navigate({ pathname: '/new', params: { folder: String(id) } });
                }
            }),
        );
    }

    if (removing && existing) {
        return (
            <Sheet open title={t('Delete the folder?')} onClose={() => setRemoving(false)}>
                <Txt>{t('The chats stay, only the folder and its rules go away.')}</Txt>
                <Button
                    kind="danger"
                    busy={busy}
                    onPress={() => void change(send('DELETE', `/folders/${existing.id}`))}
                >
                    {t('Delete')}
                </Button>
            </Sheet>
        );
    }

    return (
        <Sheet
            open
            title={existing ? t('Folder') : t('New folder')}
            onClose={onClose}
            footer={
                <View style={{ flexDirection: 'row', gap: 8 }}>
                    {existing && (
                        <Button kind="danger" onPress={() => setRemoving(true)}>
                            {t('Delete')}
                        </Button>
                    )}
                    <Button busy={busy} disabled={name.trim() === ''} style={{ flex: 1 }} onPress={() => void save()}>
                        {existing ? t('Save') : t('Create')}
                    </Button>
                </View>
            }
        >
            <Labeled autoFocus={!existing} label={t('Name')} value={name} maxLength={80} onChangeText={setName} />
            <Labeled
                multiline
                label={t('Rules for answers')}
                hint={t('Every chat in this folder follows them.')}
                placeholder={t('For example: answer briefly and in a friendly tone')}
                value={instructions}
                maxLength={20_000}
                style={{ minHeight: 100, maxHeight: 220, textAlignVertical: 'top' }}
                onChangeText={setInstructions}
            />
            {existing && <Knowledge folderId={existing.id} />}
        </Sheet>
    );
}

function Labeled({ label, hint, style, ...rest }: TextInputProps & { label: string; hint?: string }) {
    const colors = useColors();

    return (
        <View style={{ gap: 6 }}>
            <Txt size="small" weight="medium">
                {label}
            </Txt>
            <TextInput
                accessibilityLabel={label}
                placeholderTextColor={colors.muted}
                selectionColor={colors.brand}
                {...rest}
                style={[styles.field, { color: colors.text, backgroundColor: colors.card }, style]}
            />
            {hint && (
                <Txt size="small" tone="muted">
                    {hint}
                </Txt>
            )}
        </View>
    );
}

/** The files that answers in this folder rest on. */
function Knowledge({ folderId }: { folderId: number }) {
    const colors = useColors();
    const url = `/folders/${folderId}/files`;
    const { data: files, refetch } = useQuery({
        queryKey: ['folder', folderId],
        queryFn: () => send<FileCard[]>('GET', url),
    });
    const [busy, setBusy] = useState(false);

    async function add() {
        const picked = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
        setBusy(true);
        for (const { uri, name, mimeType, size } of picked.assets ?? []) {
            await attempt(
                upload({ uri, name, mime: mimeType ?? 'application/octet-stream', size }).then(({ uid }) =>
                    send('PUT', `${url}/${uid}`),
                ),
            );
        }
        await refetch();
        setBusy(false);
    }

    return (
        <View style={{ gap: 8 }}>
            <Txt size="small" weight="medium">
                {t('Files for answers')}
            </Txt>
            {files !== undefined && files.length > 0 && (
                <Card style={{ paddingLeft: 14, paddingRight: 4 }}>
                    {files.map((file) => (
                        <View
                            key={file.uid}
                            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10 }}
                        >
                            <FileTextIcon size={16} color={colors.muted} />
                            <Txt size="small" numberOfLines={1} style={{ flex: 1 }}>
                                {file.name}
                            </Txt>
                            <IconButton
                                small
                                icon={XIcon}
                                label={t('Remove :name', { name: file.name })}
                                onPress={() => void attempt(send('DELETE', `${url}/${file.uid}`).then(() => refetch()))}
                            />
                        </View>
                    ))}
                </Card>
            )}
            <Button
                small
                kind="plain"
                icon={PlusIcon}
                busy={busy}
                style={{ alignSelf: 'flex-start' }}
                onPress={() => void attempt(add())}
            >
                {t('Add files')}
            </Button>
            <Txt size="small" tone="muted">
                {t('Price lists, contracts, rules. Answers in this folder look there and name the file.')}
            </Txt>
        </View>
    );
}

const styles = StyleSheet.create({
    field: {
        minHeight: 48,
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderRadius: 14,
        fontFamily: FONTS.normal,
        fontSize: 16,
    },
});
