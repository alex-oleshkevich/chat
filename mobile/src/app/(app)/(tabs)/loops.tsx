import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { PlusIcon, RepeatIcon } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Switch, View } from 'react-native';

import { NewsDot } from '@/components/bell';
import { PageTitle } from '@/components/header';
import { BAR_ROOM } from '@/components/tab-bar';
import { attempt } from '@/components/toast';
import { Button, Card, Nothing, Txt, Waiting } from '@/components/ui';
import { reason, send } from '@/lib/api';
import { describe } from '@/lib/cadence';
import { t } from '@/lib/i18n';
import { capital } from '@/lib/numbers';
import { useNews, useTasks, type Task } from '@/lib/session';
import { useColors } from '@/lib/theme';
import { go } from '@/lib/visit';

export default function Tasks() {
    const colors = useColors();
    const router = useRouter();
    const { data, error, refetch } = useTasks();
    const [pulled, setPulled] = useState(false);

    async function pull() {
        setPulled(true);
        await refetch();
        setPulled(false);
    }

    return (
        <View style={{ flex: 1 }}>
            <PageTitle
                end={
                    <Button small icon={PlusIcon} onPress={() => go(router, '/loops/new', t('New task'))}>
                        {t('New task')}
                    </Button>
                }
            >
                {t('Tasks')}
            </PageTitle>
            <FlatList
                data={data?.items ?? []}
                keyExtractor={(item) => item.uid}
                refreshControl={
                    <RefreshControl refreshing={pulled} tintColor={colors.muted} onRefresh={() => void pull()} />
                }
                contentContainerStyle={{
                    paddingHorizontal: 16,
                    paddingBottom: BAR_ROOM,
                    gap: 10,
                    width: '100%',
                    maxWidth: 720,
                }}
                ListEmptyComponent={
                    error ? <Nothing icon={RepeatIcon} title={reason(error)} /> : data ? <NoTasks /> : <Waiting />
                }
                renderItem={({ item }) => <TaskCard item={item} />}
            />
        </View>
    );
}

function TaskCard({ item }: { item: Task }) {
    const colors = useColors();
    const router = useRouter();
    const queries = useQueryClient();
    const isNew = useNews().about(`/loops/${item.uid}`);
    const [turning, setTurning] = useState<boolean>();
    const on = turning ?? item.state === 'on';

    async function turn(next: boolean) {
        setTurning(next);
        await attempt(send('PUT', `/loops/${item.uid}/state`, { on: next }));
        await queries.invalidateQueries({ queryKey: ['loops'] });
        setTurning(undefined);
    }

    return (
        <Card style={{ flexDirection: 'row', gap: 12, padding: 16 }}>
            <Pressable
                accessibilityRole="button"
                style={({ pressed }) => ({ flex: 1, gap: 3, opacity: pressed ? 0.6 : 1 })}
                onPress={() => go(router, `/loops/${item.uid}`, item.title)}
            >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Txt
                        weight="bold"
                        tone={item.state === 'paused' ? 'muted' : 'text'}
                        numberOfLines={2}
                        style={{ flexShrink: 1 }}
                    >
                        {item.title}
                    </Txt>
                    {isNew && <NewsDot />}
                </View>
                <Last item={item} />
                <Txt size="small" tone="muted">
                    {capital(item.state === 'paused' ? t('off') : describe(item.cadence))}
                </Txt>
            </Pressable>
            <Switch
                value={on}
                disabled={turning !== undefined}
                accessibilityLabel={item.title}
                trackColor={{ true: colors.brand, false: colors.edge }}
                onValueChange={(next) => void turn(next)}
            />
        </Card>
    );
}

function Last({ item: { state, last, gist } }: { item: Task }) {
    const colors = useColors();
    if (last === 'running') {
        return (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ActivityIndicator size="small" color={colors.brand} />
                <Txt>{t('Preparing a new result')}</Txt>
            </View>
        );
    }
    if (state === 'stopped' || last === 'failed') {
        return (
            <Txt tone="bad">
                {state === 'stopped' ? t('Turned off after two failures in a row') : t('It did not work last time')}
            </Txt>
        );
    }

    return (
        <Txt tone="muted" numberOfLines={2}>
            {gist === null ? t('No results yet') : gist || t('Result')}
        </Txt>
    );
}

function NoTasks() {
    const router = useRouter();
    const ideas = [
        t('Every Monday at 9 collect the news about electric cars and send me the main points'),
        t('Every day look at this page and tell me if the price changes'),
        t('On the first day of the month remind me what to pay and ask for receipts'),
    ];

    return (
        <View style={{ gap: 8 }}>
            <Nothing icon={RepeatIcon} title={t('Let it repeat without you')}>
                {t(
                    'Describe a task once in your own words. The result comes by schedule, and a bell tells you about it.',
                )}
            </Nothing>
            {ideas.map((idea) => (
                <Card key={idea}>
                    <Pressable
                        accessibilityRole="button"
                        style={({ pressed }) => ({ padding: 16, opacity: pressed ? 0.6 : 1 })}
                        onPress={() => go(router, `/loops/new?text=${encodeURIComponent(idea)}`, t('New task'))}
                    >
                        <Txt>{idea}</Txt>
                    </Pressable>
                </Card>
            ))}
        </View>
    );
}
