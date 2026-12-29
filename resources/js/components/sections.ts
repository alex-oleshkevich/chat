import { usePage } from '@inertiajs/react';
import {
    BellIcon,
    ArchiveIcon,
    BrainIcon,
    GaugeIcon,
    KeyRoundIcon,
    LockIcon,
    PaletteIcon,
    PlugIcon,
    RepeatIcon,
    SparklesIcon,
    SquareSlashIcon,
    UserIcon,
} from 'lucide-react';

import type { SectionLink } from '@/components/section-nav';
import { t } from '@/lib/i18n';

export function useMySections(): SectionLink[] {
    const { own_keys_open } = usePage().props;

    return [
        { href: '/settings', icon: UserIcon, name: t('Profile and look') },
        { href: '/settings/access', icon: LockIcon, name: t('Sign-in and security') },
        { href: '/settings/plan', icon: GaugeIcon, name: t('Plan') },
        { href: '/settings/models', icon: SparklesIcon, name: t('Models') },
        ...(own_keys_open ? [{ href: '/settings/keys', icon: KeyRoundIcon, name: t('My own keys') }] : []),
        { href: '/loops', icon: RepeatIcon, name: t('Tasks') },
        { href: '/skills', icon: SquareSlashIcon, name: t('Skills') },
        { href: '/connections', icon: PlugIcon, name: t('Connections') },
        { href: '/settings/brand', icon: PaletteIcon, name: t('Brand') },
        { href: '/settings/memory', icon: BrainIcon, name: t('Instructions and memory') },
        { href: '/settings/data', icon: ArchiveIcon, name: t('Your data') },
        { href: '/settings/notifications', icon: BellIcon, name: t('Notifications') },
    ];
}
