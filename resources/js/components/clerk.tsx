import { ClerkProvider } from '@clerk/react';
import { shadcn } from '@clerk/ui/themes';
import { Suspense, use, type ReactNode } from 'react';

import { Spinner } from '@/components/ui/spinner';
import { locale } from '@/lib/i18n';

const languages = {
    ru: () => import('@clerk/localizations/ru-RU').then((words) => words.ruRU),
    uk: () => import('@clerk/localizations/uk-UA').then((words) => words.ukUA),
    pl: () => import('@clerk/localizations/pl-PL').then((words) => words.plPL),
};

type Words = Awaited<ReturnType<(typeof languages)[keyof typeof languages]>> | undefined;

const loaded = new Map<string, Promise<Words>>();

function words(language: string) {
    const known = loaded.get(language);
    if (known) {
        return known;
    }
    const load: Promise<Words> =
        language in languages ? languages[language as keyof typeof languages]() : Promise.resolve(undefined);
    loaded.set(language, load);

    return load;
}

export const waiting = <Spinner className="mx-auto my-16 size-6 text-muted-foreground" />;

interface ClerkProps {
    publishableKey: string;
    children: ReactNode;
}

export function Clerk(props: ClerkProps) {
    return (
        <Suspense fallback={waiting}>
            <Provider {...props} />
        </Suspense>
    );
}

function Provider({ publishableKey, children }: ClerkProps) {
    return (
        <ClerkProvider
            publishableKey={publishableKey}
            localization={use(words(locale()))}
            appearance={{ theme: shadcn, variables: { colorInput: 'var(--background)' } }}
            signInUrl="/login"
            signUpUrl="/register"
            telemetry={false}
        >
            {children}
        </ClerkProvider>
    );
}
