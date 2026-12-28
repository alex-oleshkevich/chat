import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { attempt } from '@/components/toast';
import { Button, Card, Line, Pill, Txt } from '@/components/ui';
import { send } from '@/lib/api';
import { t } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import type { Step } from '@/types';

export function decide(chatUid: string, messageId: number, callId: string, allowed: boolean) {
    return attempt(
        send('PUT', `/chats/${chatUid}/messages/${messageId}/steps/${encodeURIComponent(callId)}`, { allowed }),
    );
}

interface AskCardProps {
    chatUid: string;
    messageId: number;
    step: Step;
    onDecided?: () => void;
}

/** Shows everything that is going to be sent before the person says yes. */
export function AskCard({ chatUid, messageId, step, onDecided }: AskCardProps) {
    const colors = useColors();
    const [decided, setDecided] = useState<boolean>();
    const ask = step.detail?.ask;
    if (!ask) {
        return null;
    }

    async function choose(allowed: boolean) {
        setDecided(allowed);
        if (await decide(chatUid, messageId, step.call_id, allowed)) {
            onDecided?.();
        } else {
            setDecided(undefined);
        }
    }

    const why = [
        ask.destroys && t('This may change or delete something for good.'),
        ask.seen_by_all && t('Everyone in this chat will see what comes back.'),
    ].filter(Boolean);

    return (
        <Card style={{ padding: 16, gap: 12, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line }}>
            <Pill tone="attn">{t('Needs you')}</Pill>
            <Txt size="title" weight="bold" accessibilityRole="header">
                {ask.title.charAt(0).toUpperCase() + ask.title.slice(1)}
            </Txt>
            {[...ask.rows, { label: t('Where it goes'), value: ask.to }].map((row, index) => (
                <View key={index} style={{ gap: 8 }}>
                    <Line inset={0} />
                    <View>
                        <Txt size="small" tone="muted">
                            {row.label}
                        </Txt>
                        <Txt selectable>{row.value}</Txt>
                    </View>
                </View>
            ))}
            {why.length > 0 && (
                <Txt size="small" tone="muted">
                    {why.join(' ')}
                </Txt>
            )}
            <View style={{ flexDirection: 'row', gap: 8 }}>
                <Button
                    kind="plain"
                    style={{ flex: 1 }}
                    busy={decided === false}
                    disabled={decided !== undefined}
                    onPress={() => void choose(false)}
                >
                    {t('No')}
                </Button>
                <Button
                    style={{ flex: 1.4 }}
                    busy={decided === true}
                    disabled={decided !== undefined}
                    onPress={() => void choose(true)}
                >
                    {t('Yes, do it')}
                </Button>
            </View>
        </Card>
    );
}
