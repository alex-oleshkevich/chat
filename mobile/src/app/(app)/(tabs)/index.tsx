import { useRouter } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Bell } from '@/components/bell';
import { ChatList } from '@/components/chat-list';
import { PageTitle } from '@/components/header';
import { NewChat } from '@/components/new-chat';
import { Face } from '@/components/sidebar';
import { BAR_ROOM } from '@/components/tab-bar';
import { t } from '@/lib/i18n';
import { useMe } from '@/lib/session';
import { useWide } from '@/lib/theme';

export default function Chats() {
    const router = useRouter();
    const wide = useWide();
    const { data: me } = useMe();
    if (!me) {
        return null;
    }
    // The list is already at the side of a tablet.
    if (wide) {
        return <NewChat me={me} />;
    }

    return (
        <View style={{ flex: 1 }}>
            <PageTitle
                end={
                    <>
                        <Bell />
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={t('Settings')}
                            hitSlop={6}
                            onPress={() => router.navigate('/account')}
                        >
                            <Face name={me.user.name} />
                        </Pressable>
                    </>
                }
            >
                {t('Chats')}
            </PageTitle>
            <ChatList bottom={BAR_ROOM} />
        </View>
    );
}
