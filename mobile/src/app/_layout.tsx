import { Geist_400Regular, Geist_500Medium, Geist_600SemiBold, useFonts } from '@expo-google-fonts/geist';
import { JetBrainsMono_400Regular } from '@expo-google-fonts/jetbrains-mono/400Regular';
import { ClerkProvider, useAuth } from '@clerk/expo';
import { tokenCache } from '@clerk/expo/token-cache';
import { focusManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getLocales } from 'expo-localization';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';

import { Toasts } from '@/components/toast';
import { GoneError, OverError } from '@/lib/api';
import { speak } from '@/lib/i18n';
import { forgetPerson } from '@/lib/leave';
import { useColors } from '@/lib/theme';

void SplashScreen.preventAutoHideAsync();
speak(getLocales()[0]?.languageCode ?? 'en');

const key = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
if (!key) {
    throw new Error('Put EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY into mobile/.env, see mobile/README.md.');
}

const queries = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 15_000,
            retry: (count, error) => count < 2 && !(error instanceof GoneError || error instanceof OverError),
        },
    },
});

focusManager.setEventListener((setFocused) => {
    const watching = AppState.addEventListener('change', (state) => setFocused(state === 'active'));

    return () => watching.remove();
});

export default function Root() {
    return (
        <ClerkProvider publishableKey={key!} tokenCache={tokenCache}>
            <QueryClientProvider client={queries}>
                <GestureHandlerRootView style={{ flex: 1 }}>
                    <KeyboardProvider>
                        <Screens />
                        <Toasts />
                        <StatusBar style="auto" />
                    </KeyboardProvider>
                </GestureHandlerRootView>
            </QueryClientProvider>
        </ClerkProvider>
    );
}

function Screens() {
    const colors = useColors();
    const { isLoaded, isSignedIn } = useAuth();
    const [hasFonts, fontProblem] = useFonts({
        Geist_400Regular,
        Geist_500Medium,
        Geist_600SemiBold,
        JetBrainsMono_400Regular,
    });
    const ready = isLoaded && (hasFonts || fontProblem !== null);

    useEffect(() => {
        if (ready) {
            void SplashScreen.hideAsync();
        }
    }, [ready]);
    useEffect(() => {
        if (isLoaded && !isSignedIn) {
            queries.clear();
            forgetPerson();
        }
    }, [isLoaded, isSignedIn]);

    if (!ready) {
        return null;
    }

    return (
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.canvas } }}>
            <Stack.Protected guard={isSignedIn === true}>
                <Stack.Screen name="(app)" />
            </Stack.Protected>
            <Stack.Protected guard={!isSignedIn}>
                <Stack.Screen name="sign-in" />
            </Stack.Protected>
        </Stack>
    );
}
