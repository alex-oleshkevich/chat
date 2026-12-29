import { useAuth } from '@clerk/expo';
import { useRouter } from 'expo-router';
import {
    ArchiveIcon,
    BellIcon,
    BrainIcon,
    ChevronRightIcon,
    DownloadIcon,
    GaugeIcon,
    KeyRoundIcon,
    LockIcon,
    LogOutIcon,
    PaletteIcon,
    PlugIcon,
    RepeatIcon,
    SparklesIcon,
    SquareSlashIcon,
    UserIcon,
    UsersIcon,
} from 'lucide-react-native';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Header } from '@/components/header';
import { Face } from '@/components/sidebar';
import { attempt, toast } from '@/components/toast';
import { Card, Line, Row, Txt } from '@/components/ui';
import { t } from '@/lib/i18n';
import { drafts } from '@/lib/drafts';
import { canPush, register, unregister } from '@/lib/push';
import { useMe } from '@/lib/session';
import { useColors } from '@/lib/theme';
import { go } from '@/lib/visit';

export default function Account() {
    const colors = useColors();
    const router = useRouter();
    const { bottom } = useSafeAreaInsets();
    const { signOut } = useAuth();
    const { data: me } = useMe();
    const [leaving, setLeaving] = useState(false);
    if (!me) {
        return null;
    }

    const groups = [
        [
            { icon: UserIcon, title: t('Profile and look'), path: '/settings' },
            { icon: LockIcon, title: t('Sign-in and security'), path: '/settings/access' },
            { icon: GaugeIcon, title: t('Plan'), path: '/settings/plan' },
            { icon: BellIcon, title: t('Notifications'), path: '/settings/notifications' },
        ],
        [
            { icon: RepeatIcon, title: t('Tasks'), path: '/loops' },
            { icon: SparklesIcon, title: t('Models'), path: '/settings/models' },
            ...(me.own_keys_open ? [{ icon: KeyRoundIcon, title: t('My own keys'), path: '/settings/keys' }] : []),
            { icon: SquareSlashIcon, title: t('Skills'), path: '/skills' },
            { icon: PlugIcon, title: t('Connections'), path: '/connections' },
            { icon: PaletteIcon, title: t('Brand'), path: '/settings/brand' },
            { icon: BrainIcon, title: t('Memory'), path: '/settings/memory' },
        ],
        [
            ...(me.workspace.role === 'member' ? [] : [{ icon: UsersIcon, title: t('People'), path: '/team' }]),
            { icon: ArchiveIcon, title: t('Archive'), path: '/archive' },
            { icon: DownloadIcon, title: t('Your data'), path: '/settings/data' },
        ],
    ];

    const allowNotices = () =>
        attempt(
            register(true).then((on) =>
                toast(on ? t('Notifications work.') : t('Allow notifications in the settings of the phone.')),
            ),
        );

    async function leave() {
        setLeaving(true);
        await Promise.allSettled([unregister(), drafts.save()]);
        if (!(await attempt(signOut()))) {
            register(false).catch(() => undefined);
        }
        setLeaving(false);
    }

    return (
        <View style={{ flex: 1 }}>
            <Header title={t('Settings')} />
            <ScrollView
                contentContainerStyle={{
                    padding: 16,
                    paddingBottom: bottom + 24,
                    gap: 14,
                    width: '100%',
                    maxWidth: 640,
                }}
            >
                <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16 }}>
                    <Face name={me.user.name} />
                    <View style={{ flex: 1 }}>
                        <Txt weight="medium">{me.user.name}</Txt>
                        <Txt size="small" tone="muted" numberOfLines={1}>
                            {me.user.email}
                        </Txt>
                    </View>
                </Card>
                {!me.plan.own_keys && (
                    <Card style={{ padding: 16, gap: 8 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                            <Txt weight="medium">{me.plan.name ?? t('Trial')}</Txt>
                            <Txt tone={me.plan.percent >= 80 ? 'attn' : 'muted'}>{`${me.plan.percent} %`}</Txt>
                        </View>
                        <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.fill, overflow: 'hidden' }}>
                            <View
                                style={{
                                    height: 6,
                                    width: `${Math.min(100, me.plan.percent)}%`,
                                    backgroundColor: me.plan.percent >= 80 ? colors.attn : colors.brand,
                                }}
                            />
                        </View>
                    </Card>
                )}
                {groups.map((group, index) => (
                    <Card key={index}>
                        {group.map(({ icon, title, path }, place) => (
                            <View key={path}>
                                {place > 0 && <Line inset={48} />}
                                <Row
                                    icon={icon}
                                    title={title}
                                    end={<ChevronRightIcon size={18} color={colors.muted} />}
                                    onPress={() => go(router, path, title)}
                                />
                            </View>
                        ))}
                    </Card>
                ))}
                <Card>
                    {canPush && (
                        <>
                            <Row
                                icon={BellIcon}
                                title={t('Notify me on this phone')}
                                onPress={() => void allowNotices()}
                            />
                            <Line inset={48} />
                        </>
                    )}
                    <Row
                        icon={LogOutIcon}
                        tone="bad"
                        title={t('Sign out')}
                        disabled={leaving}
                        onPress={() => void leave()}
                    />
                </Card>
            </ScrollView>
        </View>
    );
}
