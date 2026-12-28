import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getDocumentAsync } from 'expo-document-picker';
import { useRouter } from 'expo-router';
import { FileTextIcon, PlusIcon, XIcon } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { attempt } from '@/components/toast';
import { Button, Card, IconButton, Row, Segments, Sheet, Toggle, Txt, Waiting } from '@/components/ui';
import { reason, send, upload } from '@/lib/api';
import { t } from '@/lib/i18n';
import { FONTS, useColors } from '@/lib/theme';
import type { FileCard, Folder, FolderMemory } from '@/types';

interface FolderSheetProps {
    folder: Folder | 'new';
    /** The chat that goes into the new folder. */
    chatUid?: string;
    onClose: () => void;
}

type Tab = 'rules' | 'memory' | 'files';

export function FolderSheet({ folder, chatUid, onClose }: FolderSheetProps) {
    const colors = useColors();
    const router = useRouter();
    const queries = useQueryClient();
    const existing = folder === 'new' ? undefined : folder;
    const [name, setName] = useState(existing?.name ?? '');
    const [instructions, setInstructions] = useState(existing?.instructions ?? '');
    const [tab, setTab] = useState<Tab>('rules');
    const loaded = useQuery({
        queryKey: ['folder memory', existing?.id],
        enabled: existing !== undefined,
        // The memory of a moment ago cannot be saved over the one of now.
        gcTime: 0,
        staleTime: Infinity,
        queryFn: () => send<FolderMemory>('GET', `/folders/${existing?.id}/memory`),
    });
    const [edited, setEdited] = useState<FolderMemory>();
    const memory = edited ?? loaded.data;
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
            // A memory that has not come yet is not sent, so it stays as it is.
            const about = memory && {
                memory: memory.text,
                sees_common: memory.sees_common,
                memory_at: memory.updated_at,
            };

            return change(send('PUT', `/folders/${existing.id}`, { ...body, ...about }));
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
                <Txt>{t('The rules and the memory go away. The chats, files and tasks stay.')}</Txt>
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
            <Field autoFocus={!existing} label={t('Name')} value={name} maxLength={80} onChangeText={setName} />
            {existing && (
                <>
                    <Segments<Tab>
                        label={t('Folder')}
                        value={tab}
                        options={{ rules: t('Rules'), memory: t('Memory'), files: t('Files') }}
                        onChange={setTab}
                    />
                    <View style={styles.panel}>
                        {tab === 'rules' && (
                            <Field
                                multiline
                                label={t('Rules for answers')}
                                value={instructions}
                                maxLength={20_000}
                                style={styles.long}
                                onChangeText={setInstructions}
                            />
                        )}
                        {tab === 'memory' && !memory && loaded.error && <Txt tone="muted">{reason(loaded.error)}</Txt>}
                        {tab === 'memory' && !memory && !loaded.error && <Waiting />}
                        {tab === 'memory' && memory && (
                            <>
                                <Field
                                    multiline
                                    label={t('Memory of the folder')}
                                    value={memory.text}
                                    maxLength={20_000}
                                    style={styles.long}
                                    onChangeText={(text) => setEdited({ ...memory, text })}
                                />
                                <Card>
                                    <Row
                                        title={t('Use the memory for all chats too')}
                                        accessibilityRole="none"
                                        onPress={() => setEdited({ ...memory, sees_common: !memory.sees_common })}
                                        end={
                                            <Toggle
                                                value={memory.sees_common}
                                                label={t('Use the memory for all chats too')}
                                                onChange={(sees_common) => setEdited({ ...memory, sees_common })}
                                            />
                                        }
                                    />
                                </Card>
                            </>
                        )}
                        {tab === 'files' && <Knowledge folderId={existing.id} />}
                    </View>
                </>
            )}
        </Sheet>
    );
}

function Field({ label, style, ...rest }: TextInputProps & { label: string }) {
    const colors = useColors();

    return (
        <TextInput
            placeholder={label}
            accessibilityLabel={label}
            placeholderTextColor={colors.muted}
            selectionColor={colors.brand}
            {...rest}
            style={[styles.field, { color: colors.text, backgroundColor: colors.card }, style]}
        />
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
        </View>
    );
}

const styles = StyleSheet.create({
    // One height for all three, so the sheet does not jump.
    panel: { height: 260, gap: 10 },
    long: { flex: 1, textAlignVertical: 'top' },
    field: {
        minHeight: 48,
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderRadius: 14,
        fontFamily: FONTS.normal,
        fontSize: 16,
    },
});
