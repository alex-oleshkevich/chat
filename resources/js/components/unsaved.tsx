import { router } from '@inertiajs/react';
import { useEffect, useState } from 'react';

import { Confirm } from '@/components/confirm';
import { t } from '@/lib/i18n';
import { isInsideApp } from '@/lib/installed';

declare global {
    interface Window {
        /**
         * Our Android app calls it before it leaves a page that may hold work not saved. The step leads to the page before,
         * when there is one. Otherwise the address "app:leave" tells the app to go on.
         */
        leave?: (isStep: boolean) => true;
    }
}

type Way = () => void;

let ask: ((way: Way) => void) | undefined;

/** Goes at once when everything is saved, and asks the person first when something is not. */
export const unlessUnsaved = (way: Way) => (ask ? ask(way) : way());

export const leaveInApp = () => location.assign('app:leave');

// TypeScript does not know the Navigation API yet, and not every browser has it.
interface NavigateEvent extends Event {
    navigationType: string;
    destination: { key: string };
}

interface Navigation {
    currentEntry: { index: number } | null;
    entries: () => { key: string; url: string | null }[];
    traverseTo: (key: string) => unknown;
    addEventListener: (type: 'navigate', listener: (event: NavigateEvent) => void) => void;
    removeEventListener: (type: 'navigate', listener: (event: NavigateEvent) => void) => void;
}

export const { navigation } = window as { navigation?: Navigation };
export const placeInHistory = () => navigation?.currentEntry?.index;

interface UnsavedProps {
    unsaved: boolean;
    /** Where a step back inside our app leads, when that is not the page before. */
    onStep?: Way;
}

/** Stands guard over work that is not saved: links, the steps of the browser and a closed tab must not lose it. */
export function Unsaved({ unsaved, onStep }: UnsavedProps) {
    const [way, setWay] = useState<Way>();

    useEffect(() => {
        if (!isInsideApp || (!unsaved && !onStep)) {
            return;
        }
        const leave = (isStep: boolean) => {
            unlessUnsaved(isStep ? (onStep ?? (() => history.back())) : leaveInApp);

            return true as const;
        };
        window.leave = leave;

        return () => {
            if (window.leave === leave) {
                delete window.leave;
            }
        };
    }, [unsaved, onStep]);

    useEffect(() => {
        if (!unsaved) {
            return;
        }
        const here = placeInHistory();
        let returning = false;
        const stay = (event: BeforeUnloadEvent) => event.preventDefault();
        const askFor = (next: Way) =>
            setWay(() => () => {
                relieve();
                next();
            });
        // Once the browser has moved, it reads the frames of the page again, so it is stopped before that where it lets us.
        const steps = (event: NavigateEvent) => {
            if (event.navigationType === 'traverse' && event.cancelable) {
                event.preventDefault();
                const { key } = event.destination;
                askFor(() => void navigation!.traverseTo(key));
            }
        };
        const stepped = (event: PopStateEvent) => {
            event.stopImmediatePropagation();
            if (returning) {
                returning = false;

                return;
            }
            // The browser has already moved, so it goes back to the work and waits there for the answer.
            const now = placeInHistory();
            const by = here === undefined || now === undefined ? -1 : now - here;
            if (by === 0) {
                return;
            }
            returning = true;
            history.go(-by);
            askFor(() => history.go(by));
        };
        const stopVisits = router.on('before', (event) => {
            const { visit } = event.detail;
            if (visit.async || visit.prefetch || visit.only.length > 0) {
                return;
            }
            event.preventDefault();
            askFor(() => router.visit(visit.url, visit));
        });
        const relieve = () => {
            stopVisits();
            removeEventListener('beforeunload', stay);
            removeEventListener('popstate', stepped, true);
            navigation?.removeEventListener('navigate', steps);
            if (ask === askFor) {
                ask = undefined;
            }
        };
        ask = askFor;
        addEventListener('beforeunload', stay);
        addEventListener('popstate', stepped, true);
        navigation?.addEventListener('navigate', steps);

        return relieve;
    }, [unsaved]);

    return (
        <Confirm
            open={way !== undefined}
            title={t('Leave without saving?')}
            action={t('Leave')}
            onClose={() => setWay(undefined)}
            onConfirm={() => way?.()}
        >
            {t('What you changed here will be lost.')}
        </Confirm>
    );
}
