import { BellIcon, BrainIcon, ChartColumnIcon, SparklesIcon, UserIcon, UsersIcon } from 'lucide-react';

import type { SectionLink } from '@/components/section-nav';
import { t } from '@/lib/i18n';

export const operatorSections = (): SectionLink[] => [
    { href: '/operator', icon: SparklesIcon, name: t('Models') },
    { href: '/operator/accounts', icon: UsersIcon, name: t('Accounts') },
    { href: '/operator/spending', icon: ChartColumnIcon, name: t('Spending') },
];

export const workspaceSections = (): SectionLink[] => [
    { href: '/team', icon: UsersIcon, name: t('People and limits') },
    { href: '/team/spending', icon: ChartColumnIcon, name: t('Spending') },
];

export const mySections = (): SectionLink[] => [
    { href: '/settings', icon: UserIcon, name: t('Profile and look') },
    { href: '/settings/memory', icon: BrainIcon, name: t('Memory') },
    { href: '/settings/notifications', icon: BellIcon, name: t('Notifications') },
];
