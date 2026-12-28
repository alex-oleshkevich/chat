import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { toast } from '@/components/toast';
import { Button, Card, Txt } from '@/components/ui';
import { OverError, reason } from '@/lib/api';
import { shortDate, t } from '@/lib/i18n';
import type { Me } from '@/lib/session';
import { float } from '@/lib/theme';
import { go } from '@/lib/visit';

/** A plan that is used up is shown as a card with a way out, everything else as a short notice. */
export function useOver() {
    const [over, setOver] = useState<string>();

    async function attempt(work: Promise<unknown>) {
        try {
            await work;
            setOver(undefined);

            return true;
        } catch (error) {
            if (error instanceof OverError) {
                setOver(error.message);
            } else {
                toast(reason(error));
            }

            return false;
        }
    }

    return { over, attempt };
}

export function PlanOver({ me, words }: { me: Me; words: string }) {
    const router = useRouter();

    return (
        <Card style={[float, { padding: 16, gap: 12, marginBottom: 8 }]}>
            <View accessibilityRole="alert">
                <Txt weight="bold">{words}</Txt>
                <Txt tone="muted">
                    {me.plan.until
                        ? t('Your question is kept below. The plan renews on :date, or go on right now.', {
                              date: shortDate(me.plan.until),
                          })
                        : t('Your question is kept below. Choose how to go on, then send it.')}
                </Txt>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Button small onPress={() => go(router, '/plans', t('Choose a plan'))}>
                    {t('Choose a plan')}
                </Button>
                {me.own_keys_open && (
                    <Button small kind="plain" onPress={() => go(router, '/settings/keys', t('My own keys'))}>
                        {t('Use my own key')}
                    </Button>
                )}
            </View>
        </Card>
    );
}
