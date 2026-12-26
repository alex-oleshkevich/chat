import {
    BellIcon,
    BrainIcon,
    GaugeIcon,
    KeyRoundIcon,
    LockIcon,
    PlugIcon,
    SquareSlashIcon,
    UserIcon,
} from 'lucide-react';

import type { SectionLink } from '@/components/section-nav';
import { t } from '@/lib/i18n';

export const mySections = (): SectionLink[] => [
    { href: '/settings', icon: UserIcon, name: t('Profile and look') },
    { href: '/settings/access', icon: LockIcon, name: t('Sign-in and security') },
    { href: '/settings/plan', icon: GaugeIcon, name: t('Plan') },
    { href: '/settings/keys', icon: KeyRoundIcon, name: t('My own keys') },
    { href: '/skills', icon: SquareSlashIcon, name: t('Skills') },
    { href: '/connections', icon: PlugIcon, name: t('Connections') },
    { href: '/settings/memory', icon: BrainIcon, name: t('Memory') },
    { href: '/settings/notifications', icon: BellIcon, name: t('Notifications') },
];
