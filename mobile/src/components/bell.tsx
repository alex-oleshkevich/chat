import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import {
    BellIcon,
    CheckCheckIcon,
    CircleQuestionMarkIcon,
    RepeatIcon,
    UsersIcon,
    WalletIcon,
    type LucideIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { AskCard } from '@/components/ask-card';
import { attempt } from '@/components/toast';
import { Button, Card, IconButton, Line, Nothing, Sheet, Txt, Waiting } from '@/components/ui';
import { reason, send } from '@/lib/api';
import { shortDate, t } from '@/lib/i18n';
import { chatOf, stepOf } from '@/lib/links';
import { useNews, useNewsRefresh, useNotices, type Notice } from '@/lib/session';
import { useColors } from '@/lib/theme';
import { go } from '@/lib/visit';
import type { MessagePage } from '@/types';

const ICONS: Record<Notice['kind'], LucideIcon> = {
    answer: CheckCheckIcon,
    ask: CircleQuestionMarkIcon,
    loop: RepeatIcon,
    money: WalletIcon,
    team: UsersIcon,
};

const MOST_SEEN = 8;

export function NewsDot() {
    return (
        <View
            accessible
            accessibilityRole="image"
            accessibilityLabel={t('Something new')}
            style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: useColors().brand }}
        />
    );
}

/** Stands in the head only while something is new or waits for the person. */
export function Bell() {
    const colors = useColors();
    const count = useNews().pages.length;
    const [open, setOpen] = useState(false);
    if (count === 0 && !open) {
        return null;
    }

    return (
        <>
            <View>
                <IconButton icon={BellIcon} label={t(':count new', { count })} onPress={() => setOpen(true)} />
                {count > 0 && (
                    <View
                        pointerEvents="none"
                        style={[styles.badge, { backgroundColor: colors.brand, borderColor: colors.canvas }]}
                    >
                        <Txt weight="bold" tone="onBrand" style={{ fontSize: 10.5, lineHeight: 14 }}>
                            {count > 99 ? '99+' : count}
                        </Txt>
                    </View>
                )}
            </View>
            {open && <News onClose={() => setOpen(false)} />}
        </>
    );
}

/** Opens the news from a notice of the phone that has no page of its own. */
export function News({ onClose }: { onClose: () => void }) {
    const router = useRouter();
    const refresh = useNewsRefresh();
    const { data, error } = useNotices();
    const waiting = data?.items.filter((item) => item.needs) ?? [];
    const rest = data?.items.filter((item) => !item.needs) ?? [];
    const fresh = rest.filter((item) => item.is_new);
    const shown = rest.slice(0, Math.max(fresh.length, MOST_SEEN));

    function visit(item: Notice) {
        onClose();
        go(router, item.link, item.title);
    }

    return (
        <Sheet
            open
            title={t('What is new')}
            onClose={onClose}
            end={
                fresh.length > 0 && (
                    <Button small kind="plain" onPress={() => void attempt(send('PUT', '/inbox').then(refresh))}>
                        {t('Mark all as read')}
                    </Button>
                )
            }
        >
            {!data && !error && <Waiting />}
            {!data && error && <Nothing icon={BellIcon} title={reason(error)} />}
            {waiting.map((item) => (
                <Decision key={item.id} item={item} onVisit={() => visit(item)} onDone={() => void refresh()} />
            ))}
            {shown.length > 0 && (
                <Card>
                    {shown.map((item, index) => (
                        <View key={item.id}>
                            {index > 0 && <Line inset={44} />}
                            <Pressable
                                accessibilityRole="button"
                                style={({ pressed }) => ({ padding: 14, opacity: pressed ? 0.6 : 1 })}
                                onPress={() => visit(item)}
                            >
                                <Words item={item} />
                            </Pressable>
                        </View>
                    ))}
                </Card>
            )}
        </Sheet>
    );
}

function Words({ item }: { item: Notice }) {
    const colors = useColors();
    const Icon = ICONS[item.kind];

    return (
        <View style={{ flexDirection: 'row', gap: 11 }}>
            <Icon
                size={18}
                color={colors[item.needs ? 'attn' : item.is_new ? 'brand' : 'muted']}
                style={{ marginTop: 2 }}
            />
            <View style={{ flex: 1 }}>
                <Txt weight={item.needs || item.is_new ? 'medium' : 'normal'}>{item.title}</Txt>
                {item.body !== '' && (
                    <Txt size="small" tone={item.needs ? 'text' : 'muted'} numberOfLines={item.needs ? 6 : 2}>
                        {item.body}
                    </Txt>
                )}
            </View>
            <Txt size="tiny" tone="muted" style={{ marginTop: 3 }}>
                {shortDate(item.created_at)}
            </Txt>
        </View>
    );
}

/** A question of an assistant is answered right here, everything else is opened. */
function Decision({ item, onVisit, onDone }: { item: Notice; onVisit: () => void; onDone: () => void }) {
    const colors = useColors();
    const [chat, waits] = [chatOf(item.link), stepOf(item.reference)];
    // The notice holds only the beginning of the words, and a yes is given to all of them.
    const { data: step, isLoading } = useQuery({
        queryKey: ['ask', item.reference],
        queryFn: async () => {
            const { messages } = await send<MessagePage>('GET', `/chats/${chat?.uid}/messages`);
            const steps = messages.find((message) => message.id === waits?.message)?.steps ?? [];

            return steps.find((one) => one.call_id === waits?.call && one.status === 'asking') ?? null;
        },
        enabled: chat !== undefined && waits !== undefined,
    });

    if (isLoading) {
        return <Waiting />;
    }
    if (chat && waits && step) {
        return <AskCard chatUid={chat.uid} messageId={waits.message} step={step} onDecided={onDone} />;
    }

    return (
        <Card style={{ padding: 14, gap: 12, backgroundColor: colors.attnSoft }}>
            <Words item={item} />
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button small onPress={onVisit}>
                    {t('Open')}
                </Button>
                <Button small kind="plain" onPress={() => void attempt(send('PUT', `/inbox/${item.id}`).then(onDone))}>
                    {t('Not needed')}
                </Button>
            </View>
        </Card>
    );
}

const styles = StyleSheet.create({
    badge: {
        position: 'absolute',
        top: 1,
        right: 0,
        minWidth: 20,
        paddingHorizontal: 4,
        paddingVertical: 1,
        borderRadius: 10,
        borderWidth: 2,
        alignItems: 'center',
    },
});
