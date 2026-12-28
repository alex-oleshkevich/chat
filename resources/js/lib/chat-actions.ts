import { router } from '@inertiajs/react';
import { toast } from 'sonner';

import { reason, send } from '@/lib/http';
import { t } from '@/lib/i18n';
import type { ChatItem } from '@/types';

type Patch = Partial<{
    title: string;
    pinned: boolean;
    archived: boolean;
    folder_id: number;
    temporary: false;
    model_id: number;
    connections: string[];
}>;

type Target = Pick<ChatItem, 'uid'>;
type Movable = Pick<ChatItem, 'uid' | 'folder_id'>;

async function change(work: Promise<unknown>) {
    try {
        await work;
        router.reload();

        return true;
    } catch (error) {
        toast.error(reason(error));

        return false;
    }
}

export function patchChat(chat: Target, patch: Patch) {
    return change(send('PATCH', `/c/${chat.uid}`, patch));
}

/** Takes the chat to another folder, or out of its folder when that is null. */
export async function moveChat(chat: Movable, folderId: number | null) {
    if ((await patchChat(chat, { folder_id: folderId ?? 0 })) && chat.folder_id !== null) {
        tellMoved(chat);
    }
}

/** The chat was seen only by its old folder, so the person hears about that and can take it back. */
export function tellMoved(chat: Movable) {
    toast(t('The chat has moved with everything said in it. The memory of its old folder stayed there.'), {
        action: { label: t('Undo'), onClick: () => void patchChat(chat, { folder_id: chat.folder_id ?? 0 }) },
    });
}

export function restoreChat(chat: Target) {
    return change(send('POST', `/c/${chat.uid}/restore`));
}

export async function removeChat(chat: Target) {
    const isOpen = location.pathname === `/c/${chat.uid}`;
    try {
        await send('DELETE', `/c/${chat.uid}`);
    } catch (error) {
        toast.error(reason(error));

        return;
    }

    if (isOpen) {
        router.visit('/');
    } else {
        router.reload();
    }
    toast(t('Chat deleted. It stays in the archive for 30 days.'), {
        action: { label: t('Undo'), onClick: () => void restoreChat(chat) },
    });
}

export async function archiveChat(chat: Target) {
    const isOpen = location.pathname === `/c/${chat.uid}`;
    if (!(await patchChat(chat, { archived: true }))) {
        return;
    }
    if (isOpen) {
        router.visit('/');
    }
    toast(t('Chat archived.'), {
        action: { label: t('Undo'), onClick: () => void patchChat(chat, { archived: false }) },
    });
}
