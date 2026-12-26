import { Menu } from '@base-ui/react/menu';
import { Link, router, usePage } from '@inertiajs/react';
import {
    ArchiveIcon,
    CheckIcon,
    ChevronDownIcon,
    EllipsisIcon,
    FolderIcon,
    FolderOpenIcon,
    InboxIcon,
    LibraryIcon,
    LogOutIcon,
    MessageSquareIcon,
    PinIcon,
    PlusIcon,
    RepeatIcon,
    SearchIcon,
    SettingsIcon,
    ShieldIcon,
    SquareSlashIcon,
    UsersIcon,
    WalletIcon,
} from 'lucide-react';
import { memo, useMemo } from 'react';

import { chatMenu } from '@/components/chat/chat-menu';
import { IconButton } from '@/components/icon-button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import { money, t } from '@/lib/i18n';
import { clearDrafts, usePreference } from '@/lib/storage';
import { cn } from 'cn';
import type { ChatItem, Folder } from '@/types';

interface SidebarProps {
    onSearch: () => void;
    onFolder: (folder: Folder | 'new') => void;
}

const row =
    'group/row flex h-8 items-center gap-2.5 rounded-[9px] px-2.5 hover:bg-hover pointer-coarse:h-11 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground';

function sections() {
    return [
        { href: '/inbox', icon: InboxIcon, name: t('Inbox') },
        { href: '/loops', icon: RepeatIcon, name: t('Loops') },
        { href: '/library', icon: LibraryIcon, name: t('Library') },
        { href: '/skills', icon: SquareSlashIcon, name: t('Skills') },
    ];
}

export function Sidebar({ onSearch, onFolder }: SidebarProps) {
    const { url, props } = usePage();
    const { chats, folders, unread } = props.sidebar ?? { chats: [], folders: [], unread: 0 };
    const openUid = /^\/c\/([^/?]+)/.exec(url)?.[1];

    const shelves = useMemo(() => {
        const inside = new Map<number | null, ChatItem[]>();
        for (const chat of chats) {
            const list = inside.get(chat.folder_id) ?? [];
            list.push(chat);
            inside.set(chat.folder_id, list);
        }

        return inside;
    }, [chats]);

    return (
        <div className="flex h-full min-h-0 flex-col gap-3.5 px-3 pt-3.5 pb-3">
            <div className="flex items-center justify-between gap-2 ps-1">
                <WorkspaceMenu />
                <Link
                    href="/"
                    aria-label={t('New chat')}
                    title={t('New chat')}
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground hover:bg-primary/85 pointer-coarse:size-11"
                >
                    <PlusIcon className="size-4" />
                </Link>
            </div>
            <button
                type="button"
                className="flex h-9 shrink-0 items-center gap-2.5 rounded-lg bg-card ps-2.5 pe-2 text-muted-foreground shadow-lift pointer-coarse:h-11"
                onClick={onSearch}
            >
                <SearchIcon className="size-4" />
                <span className="flex-1 text-start">{t('Search')}</span>
                <kbd className="rounded-md bg-accent px-1.5 font-sans text-xs leading-5 pointer-coarse:hidden">
                    Ctrl K
                </kbd>
            </button>
            <nav aria-label={t('Sections')} className="-my-1 flex shrink-0 flex-col">
                {sections().map(({ href, icon: Icon, name }) => (
                    <Link
                        key={href}
                        href={href}
                        prefetch
                        aria-current={url.startsWith(href) ? 'page' : undefined}
                        className={cn(row, url.startsWith(href) && 'bg-hover font-medium')}
                    >
                        <Icon />
                        <span className="flex-1 truncate">{name}</span>
                        {href === '/inbox' && unread > 0 && (
                            <span
                                aria-label={t(':count new', { count: unread })}
                                className="grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1.5 text-xs font-medium text-brand-foreground tabular-nums"
                            >
                                {unread}
                            </span>
                        )}
                    </Link>
                ))}
            </nav>
            <nav
                aria-label={t('Chats')}
                className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-1 [scrollbar-width:thin]"
            >
                <section>
                    <header className="flex h-8 items-center justify-between ps-2.5 text-[12.5px] text-muted-foreground">
                        <h2>{t('Folders')}</h2>
                        <IconButton label={t('New folder')} size="icon-xs" onClick={() => onFolder('new')}>
                            <PlusIcon />
                        </IconButton>
                    </header>
                    {folders.map((folder) => (
                        <FolderRow
                            key={folder.id}
                            folder={folder}
                            chats={shelves.get(folder.id) ?? []}
                            openUid={openUid}
                            isOpenPage={url === `/?folder=${folder.id}`}
                            onEdit={onFolder}
                        />
                    ))}
                </section>
                {shelves.has(null) && (
                    <section>
                        <h2 className="flex h-8 items-center ps-2.5 text-[12.5px] text-muted-foreground">
                            {folders.length > 0 ? t('Chats without a folder') : t('Chats')}
                        </h2>
                        {shelves.get(null)?.map((chat) => (
                            <ChatRow key={chat.uid} chat={chat} open={chat.uid === openUid} />
                        ))}
                    </section>
                )}
            </nav>
            <AccountMenu />
        </div>
    );
}

interface FolderRowProps {
    folder: Folder;
    chats: ChatItem[];
    openUid: string | undefined;
    isOpenPage: boolean;
    onEdit: (folder: Folder) => void;
}

function FolderRow({ folder, chats, openUid, isOpenPage, onEdit }: FolderRowProps) {
    const [state, setState] = usePreference<'open' | 'closed'>(`folder:${folder.id}`, 'closed');
    const open = state === 'open' || chats.some((chat) => chat.uid === openUid);

    return (
        <div>
            <div className={cn(row, 'pe-1', isOpenPage && 'bg-hover font-medium')}>
                <button
                    type="button"
                    aria-expanded={open}
                    className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch text-start"
                    onClick={() => setState(open ? 'closed' : 'open')}
                >
                    {open ? (
                        <FolderOpenIcon className="size-4 shrink-0 text-muted-foreground" />
                    ) : (
                        <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span className="truncate">{folder.name}</span>
                </button>
                <span className="pe-1.5 text-xs text-muted-foreground tabular-nums group-focus-within/row:hidden group-hover/row:hidden pointer-coarse:hidden">
                    {chats.length || null}
                </span>
                <span className="hidden items-center group-focus-within/row:flex group-hover/row:flex pointer-coarse:flex">
                    <IconButton label={t('Folder settings')} size="icon-xs" onClick={() => onEdit(folder)}>
                        <EllipsisIcon />
                    </IconButton>
                    <Link
                        href={`/?folder=${folder.id}`}
                        aria-label={t('New chat in :folder', { folder: folder.name })}
                        title={t('New chat in :folder', { folder: folder.name })}
                        className="grid size-6 place-items-center rounded-md text-muted-foreground hover:text-foreground"
                    >
                        <PlusIcon className="size-3.5" />
                    </Link>
                </span>
            </div>
            {open && chats.map((chat) => <ChatRow key={chat.uid} chat={chat} open={chat.uid === openUid} nested />)}
        </div>
    );
}

interface ChatRowProps {
    chat: ChatItem;
    open: boolean;
    nested?: boolean;
}

const ChatRow = memo(function ChatRow({ chat, open, nested = false }: ChatRowProps) {
    return (
        <div className={cn(row, 'pe-1', nested && 'ps-9', open && 'bg-hover font-medium')}>
            {!nested && (chat.pinned ? <PinIcon /> : <MessageSquareIcon />)}
            <Link
                href={`/c/${chat.uid}`}
                prefetch
                cacheFor="10s"
                aria-current={open ? 'page' : undefined}
                className="flex min-w-0 flex-1 items-center self-stretch"
            >
                <span className="truncate">{chat.title}</span>
            </Link>
            {chat.answering && <Spinner className="size-3.5! text-brand!" aria-label={t('The answer is coming')} />}
            <Menu.Trigger
                handle={chatMenu}
                payload={chat}
                render={
                    <IconButton
                        label={t('Chat menu')}
                        size="icon-xs"
                        className="w-0 overflow-hidden border-0 group-hover/row:w-6 focus-visible:w-6 data-popup-open:w-6 pointer-coarse:w-10"
                    >
                        <EllipsisIcon />
                    </IconButton>
                }
            />
        </div>
    );
});

export function Monogram({ name, round = false }: { name: string; round?: boolean }) {
    return (
        <span
            aria-hidden
            className={cn(
                'grid size-7 shrink-0 place-items-center text-xs font-semibold',
                round ? 'rounded-full bg-brand-soft text-brand' : 'rounded-[9px] bg-primary text-primary-foreground',
            )}
        >
            {name.trim().slice(0, round ? 1 : 2)}
        </span>
    );
}

function WorkspaceMenu() {
    const { workspace } = usePage().props;
    if (!workspace) {
        return null;
    }
    const manages = workspace.role !== 'member';

    return (
        <DropdownMenu>
            <DropdownMenuTrigger className="flex h-9 min-w-0 items-center gap-2 rounded-lg pe-1.5 font-medium">
                <Monogram name={workspace.name} />
                <span className="truncate">{workspace.name}</span>
                <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-60">
                <DropdownMenuGroup>
                    <DropdownMenuLabel>{t('Workspaces')}</DropdownMenuLabel>
                    {workspace.all.map((item) => (
                        <DropdownMenuItem
                            key={item.id}
                            onClick={() => item.id !== workspace.id && router.post(`/workspaces/${item.id}/open`)}
                        >
                            <span className="min-w-0 flex-1 truncate">{item.name}</span>
                            {item.id === workspace.id && <CheckIcon className="text-brand" />}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>
                {manages && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem render={<Link href="/team" />}>
                            <UsersIcon />
                            {t('People and limits')}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function AccountMenu() {
    const { user, sidebar } = usePage().props;
    if (!user || !sidebar) {
        return null;
    }
    const { month_cost_nano: cost, month_limit_nano: limit } = sidebar;

    function signOut() {
        clearDrafts();
        router.post('/logout');
    }

    return (
        <DropdownMenu>
            <DropdownMenuTrigger className="flex h-10 shrink-0 items-center gap-2 rounded-lg px-2 hover:bg-hover pointer-coarse:h-12">
                <Monogram name={user.name} round />
                <span className="min-w-0 flex-1 truncate text-start font-medium">{user.name}</span>
                <span className="text-[13px] whitespace-nowrap text-muted-foreground tabular-nums">
                    {limit === null ? money(cost) : t(':spent of :limit', { spent: money(cost), limit: money(limit) })}
                </span>
                {limit !== null && <Ring share={limit === 0 ? 1 : cost / limit} />}
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" className="w-60">
                <DropdownMenuItem render={<Link href="/usage" />}>
                    <WalletIcon />
                    {t('Spending')}
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link href="/archive" />}>
                    <ArchiveIcon />
                    {t('Archive')}
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link href="/settings" />}>
                    <SettingsIcon />
                    {t('Settings')}
                </DropdownMenuItem>
                {user.is_operator && (
                    <DropdownMenuItem render={<Link href="/operator" />}>
                        <ShieldIcon />
                        {t('Service')}
                    </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={signOut}>
                    <LogOutIcon />
                    {t('Sign out')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function Ring({ share }: { share: number }) {
    const filled = Math.min(1, share) * 100;

    return (
        <svg viewBox="0 0 20 20" className="size-4 shrink-0 -rotate-90" aria-hidden>
            <circle cx="10" cy="10" r="8" fill="none" strokeWidth="3" className="stroke-input" />
            <circle
                cx="10"
                cy="10"
                r="8"
                fill="none"
                strokeWidth="3"
                pathLength="100"
                strokeDasharray={`${filled} 100`}
                className={share >= 0.9 ? 'stroke-attn' : 'stroke-brand'}
            />
        </svg>
    );
}
