import { Tabs } from 'expo-router';

import { TabBar } from '@/components/tab-bar';
import { useColors, useWide } from '@/lib/theme';

export default function TabsLayout() {
    const wide = useWide();
    const colors = useColors();

    return (
        <Tabs
            screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.canvas } }}
            tabBar={(props) => (wide ? null : <TabBar {...props} />)}
        >
            <Tabs.Screen name="index" />
            <Tabs.Screen name="loops" />
            <Tabs.Screen name="library" />
        </Tabs>
    );
}
