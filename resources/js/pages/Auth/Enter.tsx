import { SignIn, SignUp, useAuth, useClerk } from '@clerk/react';
import { Head, router, usePage } from '@inertiajs/react';
import { useEffect, useRef } from 'react';

import { Heading, Status } from '@/components/auth-layout';
import { Clerk, waiting } from '@/components/clerk';
import { followLanguage, t } from '@/lib/i18n';

interface EnterProps {
    joining: boolean;
    clerk_key: string;
    signup_open: boolean;
}

export default function Enter({ joining, clerk_key, signup_open }: EnterProps) {
    const { status } = usePage().props;
    const title = joining ? t('Create an account') : t('Sign in');

    if (!clerk_key || (joining && !signup_open)) {
        return (
            <>
                <Head title={title} />
                <Heading>{title}</Heading>
                <p>
                    {clerk_key
                        ? t('New accounts are closed for now. Please come back later.')
                        : t('Signing in is not set up yet.')}
                </p>
            </>
        );
    }

    return (
        <>
            <Head title={title} />
            <h1 className="sr-only">{title}</h1>
            <Status>{status}</Status>
            <Clerk publishableKey={clerk_key}>
                <Door joining={joining} signupOpen={signup_open} refused={!!status} />
            </Clerk>
        </>
    );
}

const flat = {
    elements: {
        rootBox: { width: '100%' },
        cardBox: {
            width: '100%',
            background: 'none',
            overflow: 'visible',
            boxShadow: 'none',
            border: 'none',
            borderRadius: 0,
        },
        card: {
            padding: 0,
            background: 'none',
            overflow: 'visible',
            boxShadow: 'none',
            border: 'none',
            borderRadius: 0,
        },
        header: { alignItems: 'flex-start', textAlign: 'start' as const },
        headerTitle: { fontSize: '28px', lineHeight: 1.25, letterSpacing: '-0.02em' },
        footer: { background: 'none', marginTop: '1.5rem' },
    },
};

interface DoorProps {
    joining: boolean;
    signupOpen: boolean;
    refused: boolean;
}

function Door({ joining, signupOpen, refused }: DoorProps) {
    const { isLoaded, isSignedIn, getToken } = useAuth();
    const { signOut } = useClerk();
    const fresh = useRef(!refused);

    useEffect(() => {
        if (!isLoaded) {
            return;
        }
        if (!isSignedIn) {
            fresh.current = true;
            return;
        }
        // Signing in again by itself after a refusal would go round forever.
        if (!fresh.current) {
            void signOut(() => undefined);
            return;
        }
        fresh.current = false;
        const onSuccess = ({ props }: { props: { locale: string } }) => followLanguage(props.locale);
        void getToken().then((token) => router.post('/login', { token: token ?? '' }, { onSuccess }));
    }, [isLoaded, isSignedIn, getToken, signOut]);

    if (!isLoaded || isSignedIn) {
        return waiting;
    }

    return joining ? (
        <SignUp
            appearance={flat}
            routing="hash"
            forceRedirectUrl="/login"
            signInForceRedirectUrl="/login"
            fallback={waiting}
        />
    ) : (
        <SignIn
            appearance={flat}
            routing="hash"
            withSignUp={signupOpen}
            forceRedirectUrl="/login"
            signUpForceRedirectUrl="/login"
            fallback={waiting}
        />
    );
}
