import { router, usePage, usePoll } from '@inertiajs/react';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { MenuIcon } from 'lucide-react';
import { toast } from 'sonner';

import { ChatMenu } from '@/components/chat/chat-menu';
import { FolderDialog } from '@/components/folder-dialog';
import { IconButton } from '@/components/icon-button';
import { SearchPalette } from '@/components/search-palette';
import { Sidebar } from '@/components/sidebar';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { t } from '@/lib/i18n';
import type { Folder } from '@/types';

const OpenDrawer = createContext<() => void>(() => undefined);

export function AppLayout({ children }: { children: ReactNode }) {
    const { url, flash, props } = usePage();
    const [searching, setSearching] = useState(false);
    const [folder, setFolder] = useState<Folder | 'new'>();
    const [drawer, setDrawer] = useState(false);
    const [drawerUrl, setDrawerUrl] = useState(url);
    if (drawerUrl !== url) {
        setDrawerUrl(url);
        setDrawer(false);
    }

    useEffect(() => {
        if (flash.toast) {
            toast(flash.toast);
        }
    }, [flash]);

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (!event.ctrlKey && !event.metaKey) {
                return;
            }
            if (event.code === 'KeyK') {
                event.preventDefault();
                setSearching((open) => !open);
            }
            if (event.code === 'KeyO' && event.shiftKey) {
                event.preventDefault();
                router.visit('/');
            }
        };
        addEventListener('keydown', onKey);

        return () => removeEventListener('keydown', onKey);
    }, []);

    const sidebar = (
        <Sidebar
            onSearch={() => {
                setDrawer(false);
                setSearching(true);
            }}
            onFolder={setFolder}
        />
    );

    return (
        <OpenDrawer value={() => setDrawer(true)}>
            <div className="flex h-dvh">
                <aside aria-label={t('Menu')} className="hidden w-66 shrink-0 md:block">
                    {sidebar}
                </aside>
                <main className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background md:my-2 md:me-2 md:rounded-2xl md:shadow-hairline">
                    {props.user && !props.user.verified && <VerifyEmail email={props.user.email} />}
                    {children}
                </main>
            </div>
            <Sheet open={drawer} onOpenChange={setDrawer}>
                <SheetContent side="left" showCloseButton={false} className="w-[min(86vw,20rem)] bg-canvas p-0">
                    <SheetTitle className="sr-only">{t('Chats')}</SheetTitle>
                    {sidebar}
                </SheetContent>
            </Sheet>
            <SearchPalette open={searching} onOpenChange={setSearching} />
            <FolderDialog folder={folder} onClose={() => setFolder(undefined)} />
            <ChatMenu onNewFolder={() => setFolder('new')} />
            <AnswersElsewhere />
            <Toaster />
        </OpenDrawer>
    );
}

export function Bar({ children }: { children: ReactNode }) {
    const openDrawer = use(OpenDrawer);

    return (
        <header className="flex h-14 shrink-0 items-center gap-2 px-2 md:ps-6 md:pe-4">
            <IconButton label={t('Chats')} size="icon-lg" className="md:hidden" onClick={openDrawer}>
                <MenuIcon />
            </IconButton>
            {children}
        </header>
    );
}

export function Title({ children }: { children: ReactNode }) {
    return <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight">{children}</h1>;
}

/** An answer in a chat that is not on the screen has no stream here, so its spinner is refreshed by asking. */
function AnswersElsewhere() {
    const { url, props } = usePage();
    const waiting = props.sidebar?.chats.some((chat) => chat.answering && !url.startsWith(`/c/${chat.uid}`)) ?? false;
    const { start, stop } = usePoll(4000, { only: ['sidebar'] }, { autoStart: false });

    useEffect(() => {
        if (waiting) {
            start();
        }

        return stop;
        // The poll handle is new on every render.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [waiting]);

    return null;
}

function VerifyEmail({ email }: { email: string }) {
    return (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 bg-attn-soft px-4 py-2 text-attn md:px-6">
            <p className="min-w-0 flex-1">{t('Confirm your email to start: we sent a link to :email.', { email })}</p>
            <Button
                variant="outline"
                size="sm"
                className="text-foreground"
                onClick={() => router.post('/verify-email', {}, { preserveScroll: true, preserveState: true })}
            >
                {t('Send again')}
            </Button>
        </div>
    );
}
