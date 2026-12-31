import { router, usePage, usePoll } from '@inertiajs/react';
import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import { MenuIcon } from 'lucide-react';
import { toast } from 'sonner';

import { NewsDot, NewsWatch, useNews } from '@/components/bell';
import { Broken } from '@/components/broken';
import { ChatMenu, type MenuChat } from '@/components/chat/chat-menu';
import { FolderDialog } from '@/components/folder-dialog';
import { IconButton } from '@/components/icon-button';
import { OfflineBar } from '@/components/install';
import { SearchPalette } from '@/components/search-palette';
import { Sidebar } from '@/components/sidebar';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { TIMEZONE } from '@/lib/cadence';
import { claimDrafts, watchDrafts } from '@/lib/drafts';
import { send } from '@/lib/http';
import { t } from '@/lib/i18n';
import { isInsideApp } from '@/lib/installed';
import { moveOldLines } from '@/lib/line';
import type { Folder } from '@/types';
import { cn } from 'cn';

const OpenDrawer = createContext<(() => void) | undefined>(undefined);

/** Editors take the whole screen, and the way out is their first button. */
const EDITORS = ['Artifact', 'Photo', 'Video', 'Loops/Edit', 'Skills/Edit'];

export function AppLayout({ children }: { children: ReactNode }) {
    const { url, flash, component, props } = usePage();
    const movedFrom = props.user && props.user.timezone !== TIMEZONE ? (props.user.timezone ?? '') : undefined;
    const editor = isInsideApp || EDITORS.includes(component);
    const [searching, setSearching] = useState(false);
    const [folder, setFolder] = useState<Folder | 'new'>();
    const [moving, setMoving] = useState<MenuChat>();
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

    const userId = props.user?.id;
    useEffect(() => {
        if (userId === undefined) {
            return;
        }
        claimDrafts(userId);
        void moveOldLines();

        return watchDrafts();
    }, [userId]);

    // Tasks made in a chat run by the clock of the person.
    useEffect(() => {
        if (movedFrom !== undefined) {
            void send('PUT', '/timezone', { timezone: TIMEZONE }).then(
                () => location.pathname === '/connections' && router.reload({ only: ['catalog'] }),
                () => undefined,
            );
        }
    }, [movedFrom]);

    useEffect(() => {
        if (isInsideApp) {
            return;
        }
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
            onFolder={(next) => {
                setMoving(undefined);
                setFolder(next);
            }}
        />
    );

    return (
        <OpenDrawer value={editor ? undefined : () => setDrawer(true)}>
            <div className="flex h-(--full)">
                {!editor && (
                    <aside aria-label={t('Menu')} className="hidden w-66 shrink-0 md:block">
                        {sidebar}
                    </aside>
                )}
                <main
                    className={cn(
                        'flex min-w-0 flex-1 flex-col overflow-hidden bg-background',
                        !editor && 'md:my-2 md:me-2 md:rounded-2xl md:shadow-hairline',
                    )}
                >
                    <OfflineBar />
                    <Broken url={url} page={component}>
                        {children}
                    </Broken>
                </main>
            </div>
            <Sheet open={drawer} onOpenChange={setDrawer}>
                <SheetContent side="left" showCloseButton={false} className="w-[min(86vw,20rem)] bg-canvas p-0">
                    <SheetTitle className="sr-only">{t('Chats')}</SheetTitle>
                    {sidebar}
                </SheetContent>
            </Sheet>
            <SearchPalette open={searching} onOpenChange={setSearching} />
            <FolderDialog folder={folder} moving={moving} onClose={() => setFolder(undefined)} />
            <ChatMenu
                onNewFolder={(chat) => {
                    setMoving(chat);
                    setFolder('new');
                }}
            />
            <AnswersElsewhere />
            <NewsWatch />
            <Toaster />
        </OpenDrawer>
    );
}

export function Bar({ children }: { children: ReactNode }) {
    const openDrawer = use(OpenDrawer);
    const { pages } = useNews();

    return (
        <header
            className={cn(
                '@container/bar flex h-14 shrink-0 items-center gap-2 pointer-coarse:overflow-x-auto pointer-coarse:[scrollbar-width:none]',
                isInsideApp && 'justify-end empty:h-5 empty:border-0',
                openDrawer ? 'px-2 md:ps-6 md:pe-4' : 'border-b px-3',
            )}
        >
            {openDrawer && (
                <IconButton label={t('Chats')} size="icon-lg" className="relative md:hidden" onClick={openDrawer}>
                    <MenuIcon />
                    {pages.length > 0 && <NewsDot className="absolute end-2.5 top-2.5 ring-2 ring-background" />}
                </IconButton>
            )}
            {children}
        </header>
    );
}

export function Title({ children }: { children: ReactNode }) {
    return isInsideApp ? null : (
        <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight">{children}</h1>
    );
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
