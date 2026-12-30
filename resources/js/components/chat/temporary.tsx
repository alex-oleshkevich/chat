import { router } from '@inertiajs/react';
import { MessageCircleDashedIcon, Trash2Icon } from 'lucide-react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import { patchChat } from '@/lib/chat-actions';
import { forgetWords } from '@/lib/drafts';
import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import { cn } from 'cn';

export function TemporarySwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
    return (
        <Button
            variant="ghost"
            size="sm"
            aria-pressed={on}
            className={cn(
                'ms-auto pointer-coarse:h-11',
                on ? 'bg-brand-soft text-brand hover:bg-brand-soft hover:text-brand' : 'text-muted-foreground',
            )}
            onClick={() => onChange(!on)}
        >
            <MessageCircleDashedIcon />
            {t('Temporary chat')}
        </Button>
    );
}

export function TemporaryNote() {
    return (
        <p className="mx-auto max-w-[34rem] px-2 text-center text-balance text-muted-foreground">
            {t('It is deleted a day after the last message.')}
        </p>
    );
}

/** Takes the place of sharing and the menu: a chat like this can only be kept or thrown away. */
export function TemporaryActions({ uid }: { uid: string }) {
    async function keep() {
        if (await patchChat({ uid }, { temporary: false })) {
            toast(t('The chat is kept.'));
        }
    }

    async function remove() {
        try {
            await send('DELETE', `/c/${uid}`);
            // The composer writes its text down once more when it leaves the page.
            router.visit('/', { onFinish: () => setTimeout(() => forgetWords(`temporary:${uid}`)) });
            toast(t('The chat is deleted for good.'));
        } catch (error) {
            toast.error(reason(error));
        }
    }

    return (
        <>
            <span className="contents pointer-coarse:@max-sm/bar:hidden">
                <Pill>
                    <MessageCircleDashedIcon />
                    <span className="max-sm:sr-only compact:sr-only">{t('Temporary')}</span>
                </Pill>
            </span>
            <Button variant="outline" size="sm" className="pointer-coarse:h-11 pointer-coarse:shrink" onClick={keep}>
                <span className="truncate">{t('Keep the chat')}</span>
            </Button>
            <IconButton label={t('Delete now')} className="pointer-coarse:size-11" onClick={remove}>
                <Trash2Icon />
            </IconButton>
        </>
    );
}
