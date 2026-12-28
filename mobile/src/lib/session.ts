import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { AppState } from 'react-native';

import { send } from '@/lib/api';
import { TIMEZONE } from '@/lib/cadence';
import { drafts } from '@/lib/drafts';
import { useKept } from '@/lib/storage';
import type { ChatItem, Folder, Loop, Model, Role, RunStatus } from '@/types';

export interface Me {
    user: { id: number; name: string; email: string; locale: string; timezone: string | null };
    workspace: { id: number; name: string; role: Role };
    plan: { name: string | null; percent: number; until: number | null; own_keys: boolean };
    /** People may work on their own keys of the providers. */
    own_keys_open: boolean;
    models: Model[];
    voice: { hears: boolean; speaks: boolean };
    /** The service has a way to search the internet. */
    internet: boolean;
}

export interface Notice {
    id: number;
    kind: 'answer' | 'ask' | 'loop' | 'money' | 'team';
    title: string;
    body: string;
    link: string;
    reference: string | null;
    needs: boolean;
    is_new: boolean;
    created_at: number;
}

export interface ShelfItem {
    uid: string;
    name: string;
    kind: string;
    is_artifact: boolean;
    starred: boolean;
    width: number | null;
    height: number | null;
    start: string | null;
    chat_uid: string | null;
    chat_title: string | null;
    updated_at: number;
}

export type Task = Pick<Loop, 'uid' | 'title' | 'prompt' | 'cadence' | 'timezone' | 'state' | 'next_at'> & {
    /** How the last run ended. */
    last: RunStatus | null;
    /** The first words of the last result. */
    gist: string | null;
};

interface Side {
    chats: ChatItem[];
    folders: Folder[];
    /** Links of what the person has not seen or decided yet. */
    news: string[];
}

const REFRESH_EVERY = 60_000;

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => send<Me>('GET', '/me') });

export const useChats = () =>
    useQuery({ queryKey: ['chats'], queryFn: () => send<Side>('GET', '/chats'), refetchInterval: REFRESH_EVERY });

export const useNotices = () =>
    useQuery({ queryKey: ['inbox'], queryFn: () => send<{ items: Notice[] }>('GET', '/inbox') });

export const useTasks = () =>
    useQuery({ queryKey: ['loops'], queryFn: () => send<{ items: Task[] }>('GET', '/loops') });

const pathOf = (link: string) => link.split(/[?#]/)[0];

export function useNews() {
    const pages = (useChats().data?.news ?? []).map(pathOf);

    return { pages, about: (path: string) => pages.some((page) => page.startsWith(path)) };
}

/** What is new, and so are the chats and tasks it is about. */
export function useNewsRefresh() {
    const queries = useQueryClient();

    return useCallback(
        () => Promise.all(['inbox', 'chats', 'loops'].map((key) => queries.invalidateQueries({ queryKey: [key] }))),
        [queries],
    );
}

/** Marks as read what the person is looking at. */
export function useSeen(address: string) {
    const refresh = useNewsRefresh();
    const here = pathOf(address);
    const seen = useNews().pages.includes(here) && useIsFocused();

    useEffect(() => {
        if (seen) {
            void send('PUT', `/inbox?about=${encodeURIComponent(here)}`)
                .then(refresh)
                .catch(() => undefined);
        }
    }, [seen, here, refresh]);
}

/** Keeps the number on the icon of the app, the clock of the person and their unsent words right. */
export function useUpkeep(me: Me | undefined) {
    const count = useNews().pages.length;
    const signedIn = me !== undefined;
    const elsewhere = signedIn && me.user.timezone !== TIMEZONE;

    useEffect(() => {
        if (signedIn) {
            void Notifications.setBadgeCountAsync(count).catch(() => undefined);
        }
    }, [signedIn, count]);
    useEffect(() => {
        if (elsewhere) {
            void send('PUT', '/timezone', { timezone: TIMEZONE }).catch(() => undefined);
        }
    }, [elsewhere]);
    useEffect(() => {
        if (!signedIn) {
            return;
        }
        const watching = AppState.addEventListener('change', drafts.refresh);

        return () => watching.remove();
    }, [signedIn]);
}

/** The models of the short list: chosen by the service, added by the person on this device, and the one in use. */
export function useShortList(models: Model[], current?: number | null) {
    const [saved, save] = useKept<number[]>('models', []);

    return {
        short: models.filter((model) => model.featured || saved.includes(model.id) || model.id === current),
        isAdded: (model: Model) => !model.featured && saved.includes(model.id),
        add: (model: Model) => {
            if (!model.featured && !saved.includes(model.id)) {
                save([...saved, model.id]);
            }
        },
        drop: (model: Model) => save(saved.filter((id) => id !== model.id)),
    };
}
