import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { decide } from '@/components/ask-card';
import { send } from '@/lib/api';
import { t } from '@/lib/i18n';
import { chatOf, stepOf } from '@/lib/links';
import { useNewsRefresh } from '@/lib/session';
import { go } from '@/lib/visit';

interface Payload {
    link?: string;
    reference?: string;
}

const project = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;

Notifications.setNotificationHandler({
    handleNotification: () =>
        Promise.resolve({
            shouldShowBanner: true,
            shouldShowList: true,
            shouldPlaySound: false,
            shouldSetBadge: true,
        }),
});

let registering: Promise<boolean> | undefined;
/** Grows when the person leaves, so a registration begun before that stops. */
let leaves = 0;

/** Tells the server where to send notices, if the person has allowed them. */
export function register(ask: boolean) {
    registering = subscribe(ask);

    return registering;
}

async function subscribe(ask: boolean) {
    const begun = leaves;
    if (!Device.isDevice || !project) {
        return false;
    }
    if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
            name: t('Notifications'),
            importance: Notifications.AndroidImportance.HIGH,
        });
    }
    let { granted } = await Notifications.getPermissionsAsync();
    if (!granted && ask) {
        ({ granted } = await Notifications.requestPermissionsAsync());
    }
    if (!granted) {
        return false;
    }
    // Both answers open the app, so a locked phone asks for its owner first.
    await Notifications.setNotificationCategoryAsync('ask', [
        { identifier: 'yes', buttonTitle: t('Yes, do it'), options: { opensAppToForeground: true } },
        { identifier: 'no', buttonTitle: t('No'), options: { opensAppToForeground: true } },
    ]);
    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: project });
    if (begun !== leaves) {
        return false;
    }
    await send('POST', '/phones', { token });

    return true;
}

/** This phone must not get the notices of a person who has left it. */
export async function unregister() {
    leaves += 1;
    // One that is still on its way would bring the phone back.
    await registering?.catch(() => undefined);
    if (canPush && (await Notifications.getPermissionsAsync()).granted) {
        const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId: project });
        await send('DELETE', '/phones', { token });
    }
}

export const canPush = Device.isDevice && project !== undefined;

export function usePush(ready: boolean) {
    const router = useRouter();
    const refresh = useNewsRefresh();
    const response = Notifications.useLastNotificationResponse();
    const handled = useRef<string>(undefined);

    useEffect(() => {
        if (ready) {
            register(false).catch(() => undefined);
        }
    }, [ready]);

    useEffect(() => {
        const watching = Notifications.addNotificationReceivedListener(() => {
            void refresh();
        });

        return () => watching.remove();
    }, [refresh]);

    useEffect(() => {
        if (!ready || !response) {
            return;
        }
        const { identifier, content } = response.notification.request;
        if (handled.current === identifier) {
            return;
        }
        handled.current = identifier;
        const { link = '/', reference } = content.data as Payload;
        const [chat, step] = [chatOf(link), stepOf(reference)];
        const { actionIdentifier: choice } = response;
        Notifications.clearLastNotificationResponse();
        void (async () => {
            if (chat && step && (choice === 'yes' || choice === 'no')) {
                await decide(chat.uid, step.message, step.call, choice === 'yes');
            }
            go(router, link);
        })();
    }, [ready, response, router]);
}
