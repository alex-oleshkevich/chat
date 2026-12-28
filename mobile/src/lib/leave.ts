import { Image } from 'expo-image';
import * as Notifications from 'expo-notifications';

import { dropCopies } from '@/lib/copies';
import { drafts } from '@/lib/drafts';
import { forgetKept } from '@/lib/storage';
import { questionArrived } from '@/lib/use-chat';
import { hush } from '@/lib/voice';

/** What one person has read, typed and saved must not greet the next one. */
export function forgetPerson() {
    hush();
    drafts.clear();
    questionArrived();
    const chores = [
        forgetKept,
        dropCopies,
        () => Image.clearMemoryCache(),
        () => Image.clearDiskCache(),
        () => Notifications.setBadgeCountAsync(0),
        () => Notifications.clearLastNotificationResponse(),
        () => Notifications.dismissAllNotificationsAsync(),
    ];
    for (const chore of chores) {
        // One that fails must not keep the others from running.
        void (async () => chore())().catch(() => undefined);
    }
}
