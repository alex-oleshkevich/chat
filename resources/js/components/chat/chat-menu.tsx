import { Menu } from '@base-ui/react/menu';
import { Link, router, usePage } from '@inertiajs/react';
import {
    ArchiveIcon,
    CornerUpLeftIcon,
    FileDownIcon,
    FolderIcon,
    FolderPlusIcon,
    PencilIcon,
    PinIcon,
    PinOffIcon,
    SquareSlashIcon,
    Trash2Icon,
    UsersIcon,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { archiveChat, moveChat, patchChat, removeChat } from '@/lib/chat-actions';
import { t } from '@/lib/i18n';
import type { ChatItem } from '@/types';
import type { Origin } from '@/components/chat/fork';

export type MenuChat = Pick<ChatItem, 'uid' | 'title' | 'folder_id' | 'pinned' | 'mine'> & {
    /** Where it was started from: on a phone there is no place for it above the chat. */
    origin?: Origin;
};

export const chatMenu = Menu.createHandle<MenuChat>();

export function ChatMenu({ onNewFolder }: { onNewFolder: (chat: MenuChat) => void }) {
    const folders = usePage().props.sidebar?.folders ?? [];
    const [renaming, setRenaming] = useState<MenuChat>();

    function rename(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const title = (new FormData(event.currentTarget).get('title') as string).trim();
        if (renaming && title) {
            void patchChat(renaming, { title });
        }
        setRenaming(undefined);
    }

    return (
        <>
            <DropdownMenu handle={chatMenu}>
                {({ payload: chat }: { payload: MenuChat | undefined }) => (
                    <DropdownMenuContent align="end" className="w-52">
                        {chat?.origin?.uid && (
                            <DropdownMenuItem
                                className="hidden pointer-coarse:flex"
                                onClick={() => router.visit(`/c/${chat.origin?.uid}?at=${chat.origin?.message_id}`)}
                            >
                                <CornerUpLeftIcon />
                                <span className="truncate">
                                    {t('Back to :chat', { chat: chat.origin.title ?? '' })}
                                </span>
                            </DropdownMenuItem>
                        )}
                        {chat && !chat.mine && (
                            <DropdownMenuItem onClick={() => router.visit(`/c/${chat.uid}?share=true`)}>
                                <UsersIcon />
                                {t('People and leaving')}
                            </DropdownMenuItem>
                        )}
                        {chat?.mine && (
                            <>
                                <DropdownMenuGroup>
                                    <DropdownMenuItem onClick={() => setRenaming(chat)}>
                                        <PencilIcon />
                                        {t('Rename')}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => patchChat(chat, { pinned: !chat.pinned })}>
                                        {chat.pinned ? <PinOffIcon /> : <PinIcon />}
                                        {chat.pinned ? t('Unpin') : t('Pin')}
                                    </DropdownMenuItem>
                                    <DropdownMenuSub>
                                        <DropdownMenuSubTrigger>
                                            <FolderIcon />
                                            {t('Move to a folder')}
                                        </DropdownMenuSubTrigger>
                                        <DropdownMenuSubContent className="max-h-[min(20rem,var(--available-height))] w-52 overflow-y-auto">
                                            <DropdownMenuRadioGroup
                                                value={chat.folder_id ?? 0}
                                                onValueChange={(id: number) =>
                                                    id !== (chat.folder_id ?? 0) && moveChat(chat, id || null)
                                                }
                                            >
                                                <DropdownMenuRadioItem closeOnClick value={0}>
                                                    {t('No folder')}
                                                </DropdownMenuRadioItem>
                                                {folders.map((folder) => (
                                                    <DropdownMenuRadioItem
                                                        closeOnClick
                                                        key={folder.id}
                                                        value={folder.id}
                                                    >
                                                        <span className="truncate">{folder.name}</span>
                                                    </DropdownMenuRadioItem>
                                                ))}
                                            </DropdownMenuRadioGroup>
                                            <DropdownMenuSeparator />
                                            <DropdownMenuItem onClick={() => onNewFolder(chat)}>
                                                <FolderPlusIcon />
                                                {t('New folder')}
                                            </DropdownMenuItem>
                                        </DropdownMenuSubContent>
                                    </DropdownMenuSub>
                                    <DropdownMenuSub>
                                        <DropdownMenuSubTrigger>
                                            <FileDownIcon />
                                            {t('Save as a file')}
                                        </DropdownMenuSubTrigger>
                                        <DropdownMenuSubContent className="w-40">
                                            {Object.entries({ pdf: 'PDF', docx: 'Word', md: 'Markdown' }).map(
                                                ([format, name]) => (
                                                    <DropdownMenuItem
                                                        key={format}
                                                        render={
                                                            <a
                                                                href={`/c/${chat.uid}/download?format=${format}`}
                                                                download
                                                            />
                                                        }
                                                    >
                                                        {name}
                                                    </DropdownMenuItem>
                                                ),
                                            )}
                                        </DropdownMenuSubContent>
                                    </DropdownMenuSub>
                                    <DropdownMenuItem render={<Link href={`/skills/new?chat=${chat.uid}`} />}>
                                        <SquareSlashIcon />
                                        {t('Save as a skill')}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem onClick={() => archiveChat(chat)}>
                                        <ArchiveIcon />
                                        {t('Archive')}
                                    </DropdownMenuItem>
                                </DropdownMenuGroup>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem variant="destructive" onClick={() => removeChat(chat)}>
                                    <Trash2Icon />
                                    {t('Delete')}
                                </DropdownMenuItem>
                            </>
                        )}
                    </DropdownMenuContent>
                )}
            </DropdownMenu>
            <Dialog open={renaming !== undefined} onOpenChange={(next) => !next && setRenaming(undefined)}>
                <DialogContent>
                    <form className="flex flex-col gap-4" onSubmit={rename}>
                        <DialogHeader>
                            <DialogTitle>{t('Rename the chat')}</DialogTitle>
                        </DialogHeader>
                        <Input name="title" aria-label={t('Name')} maxLength={120} defaultValue={renaming?.title} />
                        <DialogFooter>
                            <Button type="submit">{t('Save')}</Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </>
    );
}

export function startChatIn(folderId: number | null) {
    router.visit(folderId === null ? '/' : `/?folder=${folderId}`);
}
