import { Menu } from '@base-ui/react/menu';
import { Link, router, usePage } from '@inertiajs/react';
import {
    ArchiveIcon,
    CheckIcon,
    ChevronDownIcon,
    ChevronRightIcon,
    EllipsisIcon,
    FolderIcon,
    FolderOpenIcon,
    GaugeIcon,
    TerminalIcon,
    DownloadIcon,
    LibraryIcon,
    LogOutIcon,
    MessageSquareIcon,
    PinIcon,
    PlusIcon,
    RepeatIcon,
    SearchIcon,
    SettingsIcon,
    SplitIcon,
    StarIcon,
    UsersIcon,
} from 'lucide-react';
import { memo, useMemo, useState, type ReactNode } from 'react';
import { toast } from 'sonner';

import { Bell, NewsDot, useNews } from '@/components/bell';
import { chatMenu } from '@/components/chat/chat-menu';
import { IconButton } from '@/components/icon-button';
import { InstallDialog } from '@/components/install';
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
import { moveChat } from '@/lib/chat-actions';
import { reason, send } from '@/lib/http';
import { followLanguage, t } from '@/lib/i18n';
import { ANDROID_APP, forgetPages, install, useInstall } from '@/lib/installed';
import { closeDrafts, saveDrafts } from '@/lib/drafts';
import { usePreference } from '@/lib/storage';
import { cn } from 'cn';
import type { ChatItem, Folder } from '@/types';

interface SidebarProps {
    onSearch: () => void;
    onFolder: (folder: Folder | 'new') => void;
}

/** How many chats of one list come at once. The server has the same number. */
const PORTION = 100;

const row =
    'group/row flex h-8 items-center gap-2.5 rounded-[9px] px-2.5 hover:bg-hover pointer-coarse:h-11 [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-muted-foreground';

function sections() {
    return [
        { href: '/library', icon: LibraryIcon, name: t('Library') },
        { href: '/library?starred=true', icon: StarIcon, name: t('Favorites') },
    ];
}

function isOpen(href: string, url: string) {
    const starred = (address: string) => /[?&]starred=true/.test(address);

    return url.startsWith(href.split('?')[0]) && starred(url) === starred(href);
}

export function Sidebar({ onSearch, onFolder }: SidebarProps) {
    const { url, props } = usePage();
    const { chats, folders } = props.sidebar ?? { chats: [], folders: [] };
    const openUid = /^\/c\/([^/?]+)/.exec(url)?.[1];
    const [dragged, setDragged] = useState<ChatItem>();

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
        <div className="flex h-full min-h-0 flex-col gap-3.5 px-3 pt-3.5 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between gap-2 ps-1">
                <WorkspaceMenu />
                <Bell />
                <Link
                    href="/"
                    aria-label={t('New chat')}
                    title={t('New chat')}
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground hover:bg-primary/85 pointer-coarse:size-11"
                >
                    <PlusIcon className="size-4" />
                </Link>
            </div>
            <div className="flex min-h-0 flex-1 flex-col -mx-1 gap-3.5 px-1 low:overflow-y-auto low:overscroll-contain">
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
                            aria-current={isOpen(href, url) ? 'page' : undefined}
                            className={cn(row, isOpen(href, url) && 'bg-hover font-medium')}
                        >
                            <Icon />
                            <span className="flex-1 truncate">{name}</span>
                        </Link>
                    ))}
                </nav>
                <nav
                    aria-label={t('Chats')}
                    className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-1 [scrollbar-width:thin] low:flex-none low:overflow-visible"
                >
                    <section className="flex flex-col gap-px">
                        <header className="flex h-8 items-center justify-between ps-2.5 text-[12.5px] text-muted-foreground pointer-coarse:h-10">
                            <h2>{t('Folders')}</h2>
                            <IconButton label={t('New folder')} size="icon-xs" onClick={() => onFolder('new')}>
                                <PlusIcon />
                            </IconButton>
                        </header>
                        {folders.map((folder) => (
                            <FolderRow
                                key={folder.id}
                                folder={folder}
                                dragged={dragged}
                                onDrag={setDragged}
                                chats={shelves.get(folder.id) ?? []}
                                openUid={openUid}
                                isOpenPage={url === `/?folder=${folder.id}`}
                                onEdit={onFolder}
                            />
                        ))}
                    </section>
                    {(shelves.has(null) || dragged?.folder_id) && (
                        <Shelf folderId={null} dragged={dragged}>
                            <h2
                                className={
                                    shelves.has(null)
                                        ? 'sr-only'
                                        : 'flex h-8 items-center ps-2.5 text-[12.5px] text-muted-foreground'
                                }
                            >
                                {folders.length > 0 ? t('Chats without a folder') : t('Chats')}
                            </h2>
                            <ChatList chats={shelves.get(null) ?? []} openUid={openUid} onDrag={setDragged} />
                        </Shelf>
                    )}
                </nav>
            </div>
            <AccountMenu />
        </div>
    );
}

interface ShelfProps {
    folderId: number | null;
    dragged: ChatItem | undefined;
    children: ReactNode;
}

/** A folder, or the list without one, where a chat can be dropped. */
function Shelf({ folderId, dragged, children }: ShelfProps) {
    const [over, setOver] = useState(false);
    const takes = dragged !== undefined && dragged.folder_id !== folderId;
    if (over && !takes) {
        setOver(false);
    }

    return (
        <div
            className={cn('flex flex-col gap-px rounded-[9px]', over && 'bg-brand-soft')}
            onDragOver={(event) => {
                if (takes) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    setOver(true);
                }
            }}
            onDragLeave={({ currentTarget, relatedTarget }) => {
                if (!currentTarget.contains(relatedTarget as Node | null)) {
                    setOver(false);
                }
            }}
            onDrop={(event) => {
                setOver(false);
                if (takes) {
                    event.preventDefault();
                    void moveChat(dragged, folderId);
                }
            }}
        >
            {children}
        </div>
    );
}

type OnDrag = (chat: ChatItem | undefined) => void;

interface FolderRowProps {
    folder: Folder;
    dragged: ChatItem | undefined;
    onDrag: OnDrag;
    chats: ChatItem[];
    openUid: string | undefined;
    isOpenPage: boolean;
    onEdit: (folder: Folder) => void;
}

function FolderRow({ folder, dragged, onDrag, chats, openUid, isOpenPage, onEdit }: FolderRowProps) {
    const [state, setState] = usePreference<'open' | 'closed'>(`folder:${folder.id}`, 'closed');
    const { about } = useNews();
    const open = state === 'open' || chats.some((chat) => chat.uid === openUid);

    return (
        <Shelf folderId={folder.id} dragged={dragged}>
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
                    {!open && chats.some((chat) => about(`/c/${chat.uid}`)) && <NewsDot />}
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
                        className="grid size-6 place-items-center rounded-md text-muted-foreground hover:text-foreground pointer-coarse:size-10"
                    >
                        <PlusIcon className="size-3.5" />
                    </Link>
                </span>
            </div>
            {open && <ChatList chats={chats} openUid={openUid} onDrag={onDrag} nested />}
        </Shelf>
    );
}

interface ChatListProps {
    /** The newest ones. The rest is read when the person asks for it. */
    chats: ChatItem[];
    openUid: string | undefined;
    onDrag: OnDrag;
    nested?: boolean;
}

function ChatList({ chats, openUid, onDrag, nested = false }: ChatListProps) {
    const [older, setOlder] = useState<ChatItem[]>([]);
    const [over, setOver] = useState(false);
    const shown = new Set(chats.map((chat) => chat.uid));
    const all = [...chats, ...older.filter((chat) => !shown.has(chat.uid))];
    const last = older.at(-1) ?? chats.at(-1);
    const hasOlder = chats.length >= PORTION && !over && last !== undefined;
    const groups = groupsOf(all);
    const rowsOf = ({ main, forks }: Group) =>
        forks.length > 0 ? (
            <ForkedRow key={main.uid} main={main} forks={forks} openUid={openUid} onDrag={onDrag} />
        ) : (
            <ChatRow
                key={main.uid}
                chat={main}
                open={main.uid === openUid}
                onDrag={onDrag}
                className={nested ? 'ps-9' : undefined}
                icon={nested ? null : undefined}
            />
        );

    async function read({ folder_id: folder, updated_at: before }: ChatItem) {
        try {
            const next = await send<ChatItem[]>(
                'GET',
                `/chats/older?before=${before}${folder === null ? '' : `&folder=${folder}`}`,
            );
            setOlder((known) => [...known, ...next]);
            setOver(next.length < PORTION);
        } catch (error) {
            toast.error(reason(error));
        }
    }

    return (
        <>
            {nested
                ? groups.map(rowsOf)
                : byAge(groups).map(([age, some]) => (
                      <div key={age} role="group" aria-label={age} className="not-first:mt-2">
                          <h3 className="flex h-8 items-center ps-2.5 text-[12.5px] text-muted-foreground">{age}</h3>
                          {some.map(rowsOf)}
                      </div>
                  ))}
            {hasOlder && (
                <button
                    type="button"
                    className={cn(row, 'w-full text-muted-foreground', nested && 'ps-9')}
                    onClick={() => read(last)}
                >
                    {t('Show older chats')}
                </button>
            )}
        </>
    );
}

/** A chat with the forks that stand under it. */
interface Group {
    main: ChatItem;
    forks: ChatItem[];
}

function groupsOf(chats: ChatItem[]) {
    const known = new Map(chats.map((chat) => [chat.uid, chat]));

    // An older chat may have been read before the one above it moved, so the way up is walked to its end.
    function mainOf(chat: ChatItem): ChatItem {
        const above = chat.under ? known.get(chat.under) : undefined;

        return above ? mainOf(above) : chat;
    }

    return [...Map.groupBy(chats, mainOf)].map(([main, some]): Group => ({
        main,
        forks: some.filter((chat) => chat !== main),
    }));
}

/** Pinned chats first, then by the days a person remembers. A group is as new as the newest chat in it. */
function byAge(all: Group[]) {
    const today = new Date().setHours(0, 0, 0, 0);
    const before = (days: number) => new Date(today).setDate(new Date(today).getDate() - days);
    const since = (time: number) => (group: Group) =>
        [group.main, ...group.forks].some((chat) => chat.updated_at >= time);
    const ages: [string, (group: Group) => boolean][] = [
        [t('Pinned'), ({ main }) => main.pinned],
        [t('Today'), since(today)],
        [t('Yesterday'), since(before(1))],
        [t('Last 7 days'), since(before(7))],
        [t('Earlier'), () => true],
    ];
    const groups = Map.groupBy(all, (group) => ages.find(([, fits]) => fits(group))![0]);

    return ages.flatMap(([age]) => (groups.has(age) ? [[age, groups.get(age)!] as const] : []));
}

function ChatIcon({ chat }: { chat: ChatItem }) {
    const Icon = chat.pinned ? PinIcon : chat.by_task ? RepeatIcon : chat.forked ? SplitIcon : MessageSquareIcon;

    return <Icon />;
}

interface ForkedRowProps {
    main: ChatItem;
    forks: ChatItem[];
    openUid: string | undefined;
    onDrag: OnDrag;
}

/** The line from a chat down to its forks, with a bend before the title of each. Its parts overlap, so its color is solid. */
const BRANCH =
    'relative ps-14 [--line:color-mix(in_srgb,var(--muted-foreground)_40%,var(--canvas))] before:absolute before:start-10 before:-top-1 before:bottom-1/2 before:w-2.5 before:rounded-es-lg before:border-s before:border-b before:border-(--line) pointer-coarse:before:-top-2';
const BRANCH_ON =
    'after:absolute after:start-10 after:top-1/2 after:-bottom-px after:-mt-2 after:border-s after:border-(--line)';

function ForkedRow({ main, forks, openUid, onDrag }: ForkedRowProps) {
    const [state, setState] = usePreference<'open' | 'closed'>(`forks:${main.uid}`, 'open');
    const { about } = useNews();
    const open = state === 'open';
    const Chevron = open ? ChevronDownIcon : ChevronRightIcon;

    return (
        <>
            <ChatRow
                chat={main}
                open={main.uid === openUid}
                onDrag={onDrag}
                holds={!open && forks.some((fork) => fork.uid === openUid)}
                hidesNews={!open && forks.some((fork) => about(`/c/${fork.uid}`))}
                hidesAnswer={!open && forks.some((fork) => fork.answering)}
                icon={
                    <button
                        type="button"
                        aria-label={t('Chats started from here')}
                        aria-expanded={open}
                        className="relative -ms-2 -me-2 grid w-8 shrink-0 pointer-coarse:-ms-2.5 pointer-coarse:-me-3.5 pointer-coarse:w-10 place-items-center self-stretch rounded-[9px] text-muted-foreground hover:text-foreground"
                        onClick={() => setState(open ? 'closed' : 'open')}
                    >
                        <Chevron className="size-4" />
                    </button>
                }
            />
            {open &&
                forks.map((fork, at) => (
                    <ChatRow
                        key={fork.uid}
                        chat={fork}
                        open={fork.uid === openUid}
                        onDrag={onDrag}
                        className={cn(BRANCH, at < forks.length - 1 && BRANCH_ON)}
                        icon={null}
                    />
                ))}
        </>
    );
}

interface ChatRowProps {
    chat: ChatItem;
    open: boolean;
    onDrag: OnDrag;
    className?: string;
    /** Without it the icon tells what kind of chat this is. */
    icon?: ReactNode;
    /** The hidden forks have the open chat, news or an answer that is being written. */
    holds?: boolean;
    hidesNews?: boolean;
    hidesAnswer?: boolean;
}

const ChatRow = memo(function ChatRow({
    chat,
    open,
    onDrag,
    className,
    icon = <ChatIcon chat={chat} />,
    holds = false,
    hidesNews = false,
    hidesAnswer = false,
}: ChatRowProps) {
    const isNew = useNews().about(`/c/${chat.uid}`) || hidesNews;
    const answering = chat.answering || hidesAnswer;

    return (
        <div
            className={cn(row, 'pe-1', className, (open || holds) && 'bg-hover font-medium')}
            draggable={chat.mine}
            onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', chat.title);
                onDrag(chat);
            }}
            onDragEnd={() => onDrag(undefined)}
        >
            {icon}
            <Link
                href={`/c/${chat.uid}`}
                prefetch
                cacheFor="10s"
                // The row is dragged, not the address in it.
                draggable={false}
                aria-current={open ? 'page' : undefined}
                className="flex min-w-0 flex-1 items-center self-stretch"
            >
                <span className={cn('truncate', isNew && 'font-medium')}>{chat.title}</span>
            </Link>
            {(chat.guests > 0 || !chat.mine) && (
                <span
                    title={t('Shared chat')}
                    className="flex items-center gap-1 text-xs text-muted-foreground tabular-nums"
                >
                    <UsersIcon className="size-3.5" />
                    {chat.guests + 1}
                </span>
            )}
            {isNew && !answering && <NewsDot className="mx-1" />}
            {answering && <Spinner className="size-3.5! text-brand!" aria-label={t('The answer is coming')} />}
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
            <DropdownMenuTrigger className="flex h-9 min-w-0 items-center gap-2 rounded-lg pe-1.5 font-medium pointer-coarse:h-11">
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
                            {t('People')}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

const SAVING_MS = 3000;

function AccountMenu() {
    const { user, plan } = usePage().props;
    const way = useInstall();
    const [explaining, setExplaining] = useState(false);
    if (!user) {
        return null;
    }

    async function signOut() {
        // Words typed a moment ago must reach the server first, as nothing of them stays here.
        await Promise.race([saveDrafts(), new Promise((resolve) => setTimeout(resolve, SAVING_MS))]);
        void forgetPages();
        router.post(
            '/logout',
            {},
            {
                onSuccess: ({ props }) => {
                    closeDrafts();
                    followLanguage(props.locale);
                },
            },
        );
    }

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger className="flex h-10 shrink-0 items-center gap-2 rounded-lg px-2 hover:bg-hover pointer-coarse:h-12">
                    <Monogram name={user.name} round />
                    <span className="min-w-0 flex-1 truncate text-start font-medium">{user.name}</span>
                    {plan && !plan.own_keys && (
                        <span
                            className={cn(
                                'shrink-0 text-xs whitespace-nowrap tabular-nums',
                                plan.percent >= 80 ? 'font-medium text-attn' : 'text-muted-foreground',
                            )}
                            title={t(':percent % of the plan is used', { percent: plan.percent })}
                        >
                            {plan.percent} %
                        </span>
                    )}
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" className="w-60">
                    <DropdownMenuItem render={<Link href="/archive" />}>
                        <ArchiveIcon />
                        {t('Archive')}
                    </DropdownMenuItem>
                    {plan?.computer && (
                        <DropdownMenuItem render={<Link href="/settings/plan#computer" />}>
                            <TerminalIcon />
                            {t('My computer')}
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem render={<Link href="/settings/plan" />}>
                        <GaugeIcon />
                        <span className="flex-1">{plan?.name ?? t('Trial')}</span>
                        <span className="text-muted-foreground">{t('Plan')}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem render={<Link href="/settings" />}>
                        <SettingsIcon />
                        {t('Settings')}
                    </DropdownMenuItem>
                    {way && (
                        <DropdownMenuItem
                            {...(way === 'android'
                                ? { render: <a href={ANDROID_APP} download /> }
                                : { onClick: () => (way === 'ask' ? install() : setExplaining(true)) })}
                        >
                            <DownloadIcon />
                            {t('Install the app')}
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={signOut}>
                        <LogOutIcon />
                        {t('Sign out')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <InstallDialog open={explaining} onOpenChange={setExplaining} />
        </>
    );
}
