import { router, usePage } from '@inertiajs/react';
import { CloudOffIcon, PlusSquareIcon, ShareIcon } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { shortDate, t } from '@/lib/i18n';
import { useInstall, useOnline } from '@/lib/installed';

const RETRY_EVERY = 15_000;

/** Browsers of Apple do not ask, so the person is shown where to press. */
export function InstallDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
    const onMac = useInstall() === 'mac';
    const steps: ReactNode[] = onMac
        ? [t('Open the File menu of Safari'), t('Choose “Add to Dock”')]
        : [
              <>
                  {t('Press “Share” in the browser')} <ShareIcon className="inline size-4 align-text-bottom" />
              </>,
              <>
                  {t('Choose “Add to Home Screen”')} <PlusSquareIcon className="inline size-4 align-text-bottom" />
              </>,
              t('Open the app from the new icon'),
          ];

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{t('Install the app')}</DialogTitle>
                    <DialogDescription>
                        {t(
                            'It opens in its own window, shows notifications and keeps opened chats without the internet.',
                        )}
                    </DialogDescription>
                </DialogHeader>
                <ol className="flex flex-col gap-3">
                    {steps.map((step, index) => (
                        <li key={index} className="flex items-center gap-3">
                            <span
                                aria-hidden
                                className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-soft text-[13px] font-semibold text-brand"
                            >
                                {index + 1}
                            </span>
                            <span>{step}</span>
                        </li>
                    ))}
                </ol>
            </DialogContent>
        </Dialog>
    );
}

/** Says that the page is a saved copy and returns to the living one as soon as possible. */
export function OfflineBar() {
    const { saved_at: savedAt } = usePage().props;
    const online = useOnline();
    const cut = !online || savedAt !== undefined;

    useEffect(() => {
        if (!online || savedAt === undefined) {
            return;
        }
        const first = window.setTimeout(() => router.reload(), 1000);
        const timer = window.setInterval(() => router.reload(), RETRY_EVERY);

        return () => {
            clearTimeout(first);
            clearInterval(timer);
        };
    }, [online, savedAt]);

    return cut ? (
        <p
            role="status"
            className="flex shrink-0 items-center justify-center gap-2 bg-muted px-4 py-1.5 text-center text-[13px] text-muted-foreground"
        >
            <CloudOffIcon className="size-3.5 shrink-0" />
            {savedAt === undefined
                ? t('No connection')
                : t('No connection. Saved copy, :time', { time: shortDate(savedAt) })}
        </p>
    ) : null;
}
