import { useAuth, UserProfile } from '@clerk/react';
import { Head, router } from '@inertiajs/react';

import { Clerk, waiting } from '@/components/clerk';
import { Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';

// Clerk measures its card by the window, which is wider than the place beside the menu.
const NARROW = '@media (min-width: 768px) and (max-width: 1199px)';
const looks = {
    rootBox: { width: '100%' },
    cardBox: { width: '100%', [NARROW]: { height: 'auto', flexDirection: 'column' } },
    navbar: { [NARROW]: { flex: 'none', width: '100%', maxWidth: 'none', marginInlineEnd: 0 } },
    profileSection: { [NARROW]: { flexDirection: 'column-reverse', alignItems: 'stretch', gap: '0.5rem' } },
    profileSectionContent: { [NARROW]: { width: '100%' } },
};

export default function Access({ clerk_key }: { clerk_key: string }) {
    return (
        <>
            <Head title={t('Sign-in and security')} />
            <Sectioned title={t('Settings')} sections={useMySections()}>
                <Clerk publishableKey={clerk_key}>
                    <Profile />
                </Clerk>
            </Sectioned>
        </>
    );
}

function Profile() {
    const { isLoaded, isSignedIn } = useAuth();

    if (!isLoaded) {
        return waiting;
    }

    return isSignedIn ? (
        <UserProfile routing="hash" fallback={waiting} appearance={{ elements: looks }} />
    ) : (
        <div className="flex max-w-xl flex-col items-start gap-4">
            <p>{t('To change your email or password, sign in once more: it has been a while.')}</p>
            <Button onClick={() => router.post('/logout')}>{t('Sign in again')}</Button>
        </div>
    );
}
