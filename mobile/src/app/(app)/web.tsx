import { useAuthenticatedWebView } from '@clerk/expo/native-to-web';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { GlobeIcon } from 'lucide-react-native';
import { useEffect, useRef, useState, type ComponentType, type Ref } from 'react';
import { BackHandler, Linking, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import type { AndroidWebViewProps, IOSWebViewProps } from 'react-native-webview/lib/WebViewTypes';

import { Header } from '@/components/header';
import { Button, Nothing, Waiting } from '@/components/ui';
import { SITE } from '@/lib/api';
import { t } from '@/lib/i18n';
import { chatOf } from '@/lib/links';
import { useSeen } from '@/lib/session';
import { useColors } from '@/lib/theme';
import { go } from '@/lib/visit';

// The types of the props for Windows do not agree with this version of React Native and turn all of them into never.
const Page = WebView as unknown as ComponentType<
    Partial<Omit<IOSWebViewProps, keyof AndroidWebViewProps> & AndroidWebViewProps> & { ref?: Ref<WebView> }
>;

const originOf = (address: string) => /^https?:\/\/[^/?#]+/i.exec(address)?.[0].toLowerCase();

/** The pages that have no screen of their own yet, signed in as the person of the app. */
export default function WebPage() {
    const { path = '/', title = '' } = useLocalSearchParams<{ path: string; title?: string }>();
    const colors = useColors();
    const router = useRouter();
    const { bottom } = useSafeAreaInsets();
    const page = useRef<WebView>(null);
    const [deep, setDeep] = useState(false);
    const place = useRef('');
    const own = path.startsWith('/') && !path.startsWith('//');
    useSeen(path);
    const { status, webViewProps, retry } = useAuthenticatedWebView({
        destination: own ? SITE + path : SITE,
        onShouldStartLoadWithRequest: ({ url, isTopFrame }) => {
            if (isTopFrame === false || originOf(url) === originOf(SITE)) {
                return true;
            }
            if (/^(https?|mailto|tel):/i.test(url)) {
                void Linking.openURL(url).catch(() => undefined);
            }

            return false;
        },
    });

    useEffect(() => {
        const watching = BackHandler.addEventListener('hardwareBackPress', () => {
            if (deep) {
                page.current?.goBack();
            }

            return deep;
        });

        return () => watching.remove();
    }, [deep]);

    return (
        <View style={{ flex: 1, paddingBottom: bottom }}>
            <Header title={title} />
            <View style={{ flex: 1 }}>
                {status === 'error' || status === 'signed-out' ? (
                    <Nothing
                        icon={GlobeIcon}
                        title={t('The page did not open.')}
                        action={
                            <>
                                <Button small onPress={retry}>
                                    {t('Try again')}
                                </Button>
                                <Button small kind="plain" onPress={() => router.back()}>
                                    {t('Back')}
                                </Button>
                            </>
                        }
                    />
                ) : (
                    <>
                        {webViewProps && (
                            <Page
                                {...webViewProps}
                                ref={page}
                                // Nothing of this person stays in the browser of the app after the page.
                                incognito
                                allowsBackForwardNavigationGestures
                                style={{ flex: 1, backgroundColor: colors.canvas }}
                                onNavigationStateChange={({ canGoBack, url }) => {
                                    setDeep(status === 'ready' && canGoBack);
                                    const link = url.startsWith(`${SITE}/`) ? url.slice(SITE.length) : '';
                                    // One visit is told about several times.
                                    if (url !== place.current && chatOf(link)) {
                                        page.current?.goBack();
                                        go(router, link);
                                    }
                                    place.current = url;
                                }}
                            />
                        )}
                        {status !== 'ready' && (
                            <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.canvas }]}>
                                <Waiting />
                            </View>
                        )}
                    </>
                )}
            </View>
        </View>
    );
}
