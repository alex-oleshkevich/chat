import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
    AppWindowIcon,
    CheckIcon,
    ChevronDownIcon,
    FolderIcon,
    ImageIcon,
    MessageCircleDashedIcon,
    PaperclipIcon,
    RepeatIcon,
} from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Composer, type ComposerHandle } from '@/components/composer';
import { Header } from '@/components/header';
import { PlanOver, useOver } from '@/components/plan-over';
import { Talk } from '@/components/talk';
import { Button, Card, IconButton, Row, Sheet, Txt } from '@/components/ui';
import { send } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useChats, type Me } from '@/lib/session';
import { useKept } from '@/lib/storage';
import { useColors, useWide } from '@/lib/theme';
import { questionArrived, questionId } from '@/lib/use-chat';
import { go } from '@/lib/visit';
import type { FileCard, Folder, Outgoing } from '@/types';

const NEWCOMER_CHATS = 3;

interface NewChatProps {
    me: Me;
    folderId?: number | null;
    /** A picture the person wants to ask about. */
    file?: Pick<FileCard, 'uid' | 'name'>;
}

export function NewChat({ me, folderId = null, file }: NewChatProps) {
    const router = useRouter();
    const wide = useWide();
    const queries = useQueryClient();
    const { bottom } = useSafeAreaInsets();
    const { data } = useChats();
    const composer = useRef<ComposerHandle>(null);
    const [lastModel, setLastModel] = useKept<number | null>('model', null);
    const [web, setWeb] = useKept('web', true);
    const [folder, setFolder] = useState(folderId);
    const [temporary, setTemporary] = useState(false);
    const [talking, setTalking] = useState(false);
    const { over, attempt } = useOver();
    const model = me.models.find((one) => one.id === lastModel) ?? me.models[0];
    // Without a real name the sign-in leaves us the beginning of the address, and nobody is called that.
    const name = me.user.email.startsWith(`${me.user.name}@`) ? undefined : me.user.name.split(' ')[0];

    async function begin({ text: content, files, aloud, depth }: Outgoing) {
        const uids = files.map((one) => one.uid);

        return attempt(
            send<{ uid: string }>('POST', '/chats', {
                client_id: questionId([content, ...uids].join()),
                content,
                files: uids,
                model_id: model?.id,
                folder_id: folder,
                web,
                aloud,
                depth,
                temporary,
            }).then(({ uid }) => {
                questionArrived();
                void queries.invalidateQueries({ queryKey: ['chats'] });
                const to = { pathname: '/c/[uid]', params: { uid, ...(aloud ? { talk: '1' } : {}) } } as const;
                if (wide) {
                    router.navigate(to);
                } else {
                    router.replace(to);
                }
            }),
        );
    }

    const starters = [
        {
            icon: ImageIcon,
            title: t('Draw a picture'),
            onPress: () => composer.current?.begin(`${t('Draw a picture:')} `),
        },
        {
            icon: AppWindowIcon,
            title: t('Make a web page'),
            onPress: () => composer.current?.begin(`${t('Make a web page:')} `),
        },
        { icon: PaperclipIcon, title: t('Ask about a file'), onPress: () => composer.current?.pickFiles() },
        {
            icon: RepeatIcon,
            title: t('Hand over what repeats'),
            onPress: () => go(router, '/loops/new', t('New task')),
        },
    ];

    return (
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
            <Header
                title={wide ? '' : t('New chat')}
                detail={wide ? undefined : model?.name}
                // A folder keeps its chats, so a chat inside it cannot be temporary.
                end={
                    me.models.length > 0 && folder === null ? (
                        <IconButton
                            raised={!wide}
                            icon={MessageCircleDashedIcon}
                            tone={temporary ? 'brand' : 'text'}
                            label={t('Temporary chat')}
                            accessibilityState={{ selected: temporary }}
                            onPress={() => setTemporary(!temporary)}
                        />
                    ) : undefined
                }
            />
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.middle}>
                <Txt size="display" weight="bold" accessibilityRole="header" style={{ textAlign: 'center' }}>
                    {me.models.length === 0
                        ? t('The models are on their way')
                        : temporary
                          ? t('Temporary chat')
                          : name
                            ? t('What shall we do, :name?', { name })
                            : t('What shall we do?')}
                </Txt>
                {temporary && (
                    <Txt tone="muted" style={{ textAlign: 'center' }}>
                        {t('It is deleted a day after the last message.')}
                    </Txt>
                )}
                {!temporary && data !== undefined && data.folders.length > 0 && (
                    <FolderChoice folders={data.folders} value={folder} onChange={setFolder} />
                )}
            </ScrollView>
            {me.models.length > 0 && (
                <View style={[styles.foot, { paddingBottom: bottom + 10 }]}>
                    {!temporary && data !== undefined && data.chats.length < NEWCOMER_CHATS && (
                        <View style={styles.starters}>
                            {starters.map(({ title, ...rest }) => (
                                <Button key={title} small kind="plain" {...rest}>
                                    {title}
                                </Button>
                            ))}
                        </View>
                    )}
                    {over !== undefined && <PlanOver me={me} words={over} />}
                    <Composer
                        ref={composer}
                        me={me}
                        draftKey={temporary ? 'temporary:new' : `new:${folderId ?? 0}`}
                        files={file && [{ kind: 'image', ...file } as FileCard]}
                        model={model}
                        onModel={setLastModel}
                        web={web}
                        onWeb={setWeb}
                        onAsk={begin}
                        onTalk={() => setTalking(true)}
                    />
                </View>
            )}
            {talking && <Talk onSay={begin} onClose={() => setTalking(false)} />}
        </KeyboardAvoidingView>
    );
}

interface FolderChoiceProps {
    folders: Folder[];
    value: number | null;
    onChange: (id: number | null) => void;
}

function FolderChoice({ folders, value, onChange }: FolderChoiceProps) {
    const colors = useColors();
    const [open, setOpen] = useState(false);
    const current = folders.find((folder) => folder.id === value);

    return (
        <>
            <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [styles.folder, { backgroundColor: colors.fill, opacity: pressed ? 0.7 : 1 }]}
                onPress={() => setOpen(true)}
            >
                <FolderIcon size={16} color={colors.muted} />
                <Txt size="small" weight="medium" numberOfLines={1} style={{ flexShrink: 1 }}>
                    {current?.name ?? t('No folder')}
                </Txt>
                <ChevronDownIcon size={16} color={colors.muted} />
            </Pressable>
            <Sheet open={open} title={t('Folder')} onClose={() => setOpen(false)}>
                <Card>
                    {[{ id: null, name: t('No folder') }, ...folders].map(({ id, name }) => (
                        <Row
                            key={id ?? 0}
                            icon={FolderIcon}
                            title={name}
                            accessibilityState={{ selected: id === value }}
                            end={id === value && <CheckIcon size={18} color={colors.brand} />}
                            onPress={() => {
                                onChange(id);
                                setOpen(false);
                            }}
                        />
                    ))}
                </Card>
            </Sheet>
        </>
    );
}

const styles = StyleSheet.create({
    middle: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: 24, gap: 14 },
    foot: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 12, paddingTop: 8 },
    starters: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingBottom: 14 },
    folder: {
        minHeight: 38,
        maxWidth: 280,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 7,
        paddingHorizontal: 14,
        borderRadius: 19,
    },
});
