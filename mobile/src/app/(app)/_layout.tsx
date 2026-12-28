import { useAuth } from '@clerk/expo';
import { Stack } from 'expo-router';
import { CloudOffIcon } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Sidebar } from '@/components/sidebar';
import { attempt } from '@/components/toast';
import { Button, Nothing, Waiting } from '@/components/ui';
import { reason } from '@/lib/api';
import { speak, t } from '@/lib/i18n';
import { unregister, usePush } from '@/lib/push';
import { useMe, useUpkeep } from '@/lib/session';
import { useColors, useWide } from '@/lib/theme';

export const unstable_settings = { initialRouteName: '(tabs)' };

export default function AppLayout() {
    const colors = useColors();
    const wide = useWide();
    const { signOut } = useAuth();
    const { data: me, error, refetch } = useMe();
    const [leaving, setLeaving] = useState(false);
    usePush(me !== undefined && !leaving);
    useUpkeep(me);

    if (!me) {
        return (
            <SafeAreaView style={{ flex: 1, justifyContent: 'center', backgroundColor: colors.canvas }}>
                {error ? (
                    <Nothing
                        icon={CloudOffIcon}
                        title={reason(error)}
                        action={
                            <>
                                <Button onPress={() => void refetch()}>{t('Try again')}</Button>
                                <Button
                                    kind="plain"
                                    busy={leaving}
                                    onPress={() => {
                                        setLeaving(true);
                                        void unregister()
                                            .catch(() => undefined)
                                            .then(() => attempt(signOut()))
                                            .then(() => setLeaving(false));
                                    }}
                                >
                                    {t('Sign out')}
                                </Button>
                            </>
                        }
                    />
                ) : (
                    <Waiting />
                )}
            </SafeAreaView>
        );
    }
    speak(me.user.locale);

    return (
        <View key={me.user.locale} style={{ flex: 1, flexDirection: 'row', backgroundColor: colors.canvas }}>
            {wide && <Sidebar me={me} />}
            <View style={{ flex: 1 }}>
                <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.canvas } }}>
                    <Stack.Screen name="(tabs)" />
                    <Stack.Screen name="new" />
                    <Stack.Screen name="c/[uid]" />
                    <Stack.Screen name="web" />
                    <Stack.Screen name="account" options={{ presentation: wide ? 'card' : 'modal' }} />
                </Stack>
            </View>
        </View>
    );
}
