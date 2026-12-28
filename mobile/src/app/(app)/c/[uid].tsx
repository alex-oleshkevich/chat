import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowDownIcon, EllipsisIcon, MessageCircleIcon } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Modal, StyleSheet, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { ChatMenu } from '@/components/chat-list';
import { Composer, type ComposerHandle } from '@/components/composer';
import { Header } from '@/components/header';
import { ModelList } from '@/components/model-list';
import { PlanOver, useOver } from '@/components/plan-over';
import { Asked, MessageView, Thinking } from '@/components/message';
import { Queue } from '@/components/queue';
import { SourceView, type Cited } from '@/components/source-view';
import { Talk } from '@/components/talk';
import { toast } from '@/components/toast';
import { Button, IconButton, Nothing, Waiting } from '@/components/ui';
import { Viewer } from '@/components/viewer';
import { reason, send } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useLine } from '@/lib/line';
import { useChats, useMe, useSeen, type Me } from '@/lib/session';
import { useColors, useWide } from '@/lib/theme';
import { useChat } from '@/lib/use-chat';
import type { FileCard, Message, MessagePage, Outgoing } from '@/types';

interface Card {
    uid: string;
    title: string;
    folder_id: number | null;
    model_id: number | null;
    web: boolean;
    role: 'owner' | 'writer' | 'reader';
    room: boolean;
    temporary: boolean;
    me: number;
}

export default function ChatScreen() {
    const router = useRouter();
    const { uid, talk } = useLocalSearchParams<{ uid: string; talk?: string }>();
    const { data: me } = useMe();
    const { data, error, refetch } = useQuery({
        queryKey: ['chat', uid],
        // The next visit begins with the newest messages.
        gcTime: 0,
        queryFn: async () => {
            const [card, page] = await Promise.all([
                send<Card>('GET', `/chats/${uid}`),
                send<MessagePage>('GET', `/chats/${uid}/messages`),
            ]);

            return { card, page };
        },
    });

    if (!data || !me) {
        return (
            <View style={{ flex: 1 }}>
                <Header title="" />
                {error ? (
                    <Nothing
                        icon={MessageCircleIcon}
                        title={reason(error)}
                        action={
                            <>
                                <Button small onPress={() => void refetch()}>
                                    {t('Try again')}
                                </Button>
                                <Button small kind="plain" onPress={() => router.replace('/')}>
                                    {t('Chats')}
                                </Button>
                            </>
                        }
                    />
                ) : (
                    <Waiting />
                )}
            </View>
        );
    }

    return <OpenChat key={uid} me={me} card={data.card} page={data.page} beginsTalking={talk === '1'} />;
}

interface OpenChatProps {
    me: Me;
    card: Card;
    page: MessagePage;
    beginsTalking: boolean;
}

function OpenChat({ me, card, page, beginsTalking }: OpenChatProps) {
    const { uid } = card;
    const colors = useColors();
    const router = useRouter();
    const wide = useWide();
    const queries = useQueryClient();
    const { bottom } = useSafeAreaInsets();
    const list = useRef<FlatList<Message>>(null);
    const composer = useRef<ComposerHandle>(null);
    const [modelId, setModelId] = useState(card.model_id);
    const [web, setWeb] = useState(card.web);
    const [cited, setCited] = useState<Cited>();
    const [picture, setPicture] = useState<FileCard>();
    const [editing, setEditing] = useState<Message>();
    const [menu, setMenu] = useState(false);
    const [again, setAgain] = useState<Message>();
    const [away, setAway] = useState(false);
    const [talking, setTalking] = useState(beginsTalking);
    const listed = useChats().data?.chats.find((chat) => chat.uid === uid);
    const title = listed?.title || card.title || t('New chat');
    const model = me.models.find((one) => one.id === modelId) ?? me.models[0];
    const reads = card.role === 'reader';

    const { over, attempt } = useOver();
    useSeen(`/c/${uid}`);

    const line = useLine(uid, attempt);
    const usedUp = over ?? line.over;
    const chat = useChat(uid, page, attempt, {
        onLine: line.set,
        onGone: () => {
            toast(t('This chat is not available any more.'));
            void queries.invalidateQueries({ queryKey: ['chats'] });
            router.replace('/');
        },
    });
    const { path, asking, answering, thinking } = chat;

    // Rows are drawn again only when their message changes, so what they call must stay the same.
    const latest = useRef({ ...chat, modelId: model?.id ?? null });
    useEffect(() => {
        latest.current = { ...chat, modelId: model?.id ?? null };
    });
    const openVersion = useCallback((id: number) => void latest.current.openVersion(id), []);
    const retry = useCallback((message: Message) => {
        if (message.parent_id !== null) {
            void latest.current.retry(message.parent_id, latest.current.modelId);
        }
    }, []);
    const cite = useCallback(
        (message: Message, number: number, sentence: string) => setCited({ message, number, sentence }),
        [],
    );

    const ask = (question: Outgoing) => {
        list.current?.scrollToOffset({ offset: 0, animated: true });

        return chat.ask(question, web, modelId, editing?.id);
    };
    const answer = path.at(-1)?.role === 'assistant' ? path.at(-1) : undefined;
    const submit = (question: Outgoing) => {
        const waits = answering || (line.questions.length > 0 && !line.paused);

        return waits && !editing ? line.add(question, web, modelId) : ask(question);
    };
    const lastDepth = path.filter((message) => message.role === 'user').at(-1)?.depth;
    const source = cited && (
        <SourceView
            chatUid={uid}
            cited={cited}
            onNumber={(number) => setCited({ ...cited, number, sentence: '' })}
            onClose={() => setCited(undefined)}
        />
    );

    return (
        <View style={{ flex: 1, flexDirection: 'row' }}>
            <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.background }}>
                <Header
                    title={title}
                    detail={card.temporary ? t('Temporary') : model?.name}
                    end={
                        <IconButton
                            raised={!wide}
                            icon={EllipsisIcon}
                            label={t('More')}
                            onPress={() => setMenu(true)}
                        />
                    }
                />
                <FlatList
                    ref={list}
                    inverted
                    data={[...path].reverse()}
                    keyExtractor={(message) => String(message.id)}
                    keyboardDismissMode="interactive"
                    keyboardShouldPersistTaps="handled"
                    maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 60 }}
                    scrollEventThrottle={100}
                    onScroll={({ nativeEvent }) => setAway(nativeEvent.contentOffset.y > 400)}
                    onEndReachedThreshold={0.6}
                    onEndReached={() => void chat.loadOlder()}
                    contentContainerStyle={styles.list}
                    ListHeaderComponent={
                        asking ? (
                            <View style={{ gap: 18, paddingTop: 22, alignItems: 'flex-end' }}>
                                <Asked
                                    text={asking.content}
                                    files={asking.files}
                                    answers={asking.answers}
                                    depth={asking.depth}
                                />
                                <View style={{ alignSelf: 'flex-start' }}>
                                    <Thinking />
                                </View>
                            </View>
                        ) : undefined
                    }
                    renderItem={({ item }) => (
                        <MessageView
                            chatUid={uid}
                            message={item}
                            thinking={thinking === item.id}
                            busy={answering || reads}
                            mine={item.user_id === null || item.user_id === card.me}
                            speaks={me.voice.speaks}
                            onSource={cite}
                            onPicture={setPicture}
                            onOpenVersion={openVersion}
                            onEdit={setEditing}
                            onRetry={retry}
                            onRetryWith={setAgain}
                        />
                    )}
                />
                {away && (
                    <IconButton
                        raised
                        icon={ArrowDownIcon}
                        label={t('To the newest message')}
                        style={[styles.down, { bottom: bottom + 84 }]}
                        onPress={() => list.current?.scrollToOffset({ offset: 0, animated: true })}
                    />
                )}
                {!reads && (
                    <View style={[styles.foot, { paddingBottom: bottom + 10 }]}>
                        {usedUp !== undefined && <PlanOver me={me} words={usedUp} />}
                        <Queue
                            questions={line.questions}
                            paused={line.paused}
                            reason={line.reason}
                            onResume={() => void line.resume(web, modelId)}
                            onRemove={(id) => void line.remove(id)}
                            onEdit={(question) =>
                                void line.remove(question.id).then((out) => out && composer.current?.put(question))
                            }
                        />
                        <Composer
                            ref={composer}
                            me={me}
                            draftKey={uid}
                            model={model}
                            onModel={setModelId}
                            web={web}
                            onWeb={setWeb}
                            answering={answering}
                            depth={lastDepth === 'research' ? 'usual' : lastDepth}
                            editing={editing}
                            onEditEnd={() => setEditing(undefined)}
                            onAsk={submit}
                            onStop={() => void chat.stop()}
                            onTalk={() => setTalking(true)}
                        />
                    </View>
                )}
            </KeyboardAvoidingView>
            {wide && source && <View style={[styles.side, { borderLeftColor: colors.line }]}>{source}</View>}
            {!wide && (
                <Modal
                    visible={source !== undefined}
                    animationType="slide"
                    presentationStyle="pageSheet"
                    onRequestClose={() => setCited(undefined)}
                >
                    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>{source}</SafeAreaView>
                </Modal>
            )}
            <Viewer file={picture} onClose={() => setPicture(undefined)} />
            {again && (
                <ModelList
                    title={t('Answer again with')}
                    models={me.models}
                    onChoose={(id) => again.parent_id !== null && void chat.retry(again.parent_id, id)}
                    onClose={() => setAgain(undefined)}
                />
            )}
            <ChatMenu
                chat={
                    menu
                        ? {
                              uid,
                              title,
                              folder_id: listed?.folder_id ?? card.folder_id,
                              pinned: listed?.pinned ?? false,
                              mine: card.role === 'owner',
                              temporary: card.temporary,
                          }
                        : undefined
                }
                onClose={() => setMenu(false)}
                onAway={() => router.replace('/')}
            />
            {talking && (
                <Talk
                    chatUid={uid}
                    answer={answer}
                    answering={answering}
                    goesOn={beginsTalking}
                    onSay={ask}
                    onStop={chat.stop}
                    onClose={() => {
                        setTalking(false);
                        router.setParams({ talk: undefined });
                    }}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    list: {
        // A short chat begins at the top. The list is upside down, so its end is there.
        flexGrow: 1,
        justifyContent: 'flex-end',
        width: '100%',
        maxWidth: 760,
        alignSelf: 'center',
        paddingHorizontal: 18,
        paddingVertical: 14,
        gap: 22,
    },
    foot: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 12, paddingTop: 6 },
    down: { position: 'absolute', alignSelf: 'center' },
    side: { width: 360, borderLeftWidth: StyleSheet.hairlineWidth },
});
