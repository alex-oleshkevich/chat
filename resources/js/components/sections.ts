import { BellIcon, BrainIcon, KeyRoundIcon, PlugIcon, SquareSlashIcon, UserIcon } from 'lucide-react';

import type { SectionLink } from '@/components/section-nav';
import { t } from '@/lib/i18n';

export const mySections = (): SectionLink[] => [
    { href: '/settings', icon: UserIcon, name: t('Profile and look') },
    { href: '/settings/access', icon: KeyRoundIcon, name: t('Sign-in and security') },
    { href: '/skills', icon: SquareSlashIcon, name: t('Skills') },
    { href: '/connections', icon: PlugIcon, name: t('Connections') },
    { href: '/settings/memory', icon: BrainIcon, name: t('Memory') },
    { href: '/settings/notifications', icon: BellIcon, name: t('Notifications') },
];
