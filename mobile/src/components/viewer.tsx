import { File, Paths } from 'expo-file-system';
import { useRouter } from 'expo-router';
import { shareAsync } from 'expo-sharing';
import { MessageSquarePlusIcon, PencilIcon, ShareIcon, XIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Picture } from '@/components/picture';
import { attempt, Toasts } from '@/components/toast';
import { Button, IconButton, Txt } from '@/components/ui';
import { API, bearer } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useColors } from '@/lib/theme';

type Shown = { uid: string; name: string };

export async function shareFile({ uid, name }: Shown) {
    const copy = new File(Paths.cache, name.replace(/[/\\]/g, ' '));
    const options = { headers: await bearer(), idempotent: true };
    const file = await File.downloadFileAsync(`${API}/files/${uid}?download=true`, copy, options);
    await shareAsync(file.uri);
}

export async function shareAnswer(chatUid: string, id: number, format: string) {
    const copy = new File(Paths.cache, `answer-${id}.${format}`);
    const options = { headers: await bearer(), idempotent: true };
    const address = `${API}/chats/${chatUid}/messages/${id}/download?format=${format}`;
    await shareAsync((await File.downloadFileAsync(address, copy, options)).uri);
}

export function Viewer({ file, onClose }: { file: Shown | undefined; onClose: () => void }) {
    const colors = useColors();
    const router = useRouter();
    const [sharing, setSharing] = useState(false);

    async function share(shown: Shown) {
        setSharing(true);
        await attempt(shareFile(shown));
        setSharing(false);
    }

    return (
        <Modal
            visible={file !== undefined}
            animationType="fade"
            statusBarTranslucent
            navigationBarTranslucent
            onRequestClose={onClose}
        >
            {file && (
                <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 }}>
                        <IconButton icon={XIcon} label={t('Close')} onPress={onClose} />
                        <Txt size="small" weight="medium" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
                            {file.name}
                        </Txt>
                        <IconButton
                            icon={ShareIcon}
                            label={t('Share')}
                            busy={sharing}
                            onPress={() => void share(file)}
                        />
                    </View>
                    <Picture
                        uid={file.uid}
                        contentFit="contain"
                        accessibilityLabel={file.name}
                        style={{ flex: 1, backgroundColor: colors.background }}
                    />
                    <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, padding: 16 }}>
                        <Button
                            kind="plain"
                            icon={MessageSquarePlusIcon}
                            onPress={() => {
                                onClose();
                                router.navigate({ pathname: '/new', params: { file: file.uid, name: file.name } });
                            }}
                        >
                            {t('Ask about it')}
                        </Button>
                        <Button
                            kind="plain"
                            icon={PencilIcon}
                            onPress={() => {
                                onClose();
                                router.push({
                                    pathname: '/web',
                                    params: { path: `/photo/${file.uid}`, title: file.name },
                                });
                            }}
                        >
                            {t('Edit')}
                        </Button>
                    </View>
                    <Toasts />
                </SafeAreaView>
            )}
        </Modal>
    );
}
