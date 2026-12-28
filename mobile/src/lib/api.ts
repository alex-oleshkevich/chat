import { getClerkInstance } from '@clerk/expo';
import { File, UploadType } from 'expo-file-system';

import { t } from '@/lib/i18n';
import type { FileCard } from '@/types';

export const SITE = (process.env.EXPO_PUBLIC_API_URL ?? 'https://chat.aresa.me').replace(/\/$/, '');
export const API = `${SITE}/api/v1`;

const MAX_UPLOAD = 50 * 1024 * 1024;

/** The plan or the monthly stop of an own key is used up. */
export class OverError extends Error {}

/** Whatever was asked for is not there, or not for this person. */
export class GoneError extends Error {}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** The token lives for a minute, so every request takes a fresh one. */
export async function bearer(): Promise<Record<string, string>> {
    const token = await getClerkInstance()
        .session?.getToken()
        .catch(() => {
            throw offline();
        });

    return token ? { Authorization: `Bearer ${token}` } : {};
}

function problemOf(status: number, body: string) {
    let message = t('Something went wrong. Please try again.');
    try {
        message = (JSON.parse(body) as { message?: string }).message || message;
    } catch {
        // A proxy in front of the server answers with a page.
    }
    if (status === 401) {
        void getClerkInstance().signOut();
    }
    if (status === 402) {
        return new OverError(message);
    }

    return status === 403 || status === 404 ? new GoneError(message) : new Error(message);
}

const offline = () => new Error(t('No connection. Check the internet and try again.'));

export async function send<T = void>(method: Method, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const response = await fetch(API + path, {
        method,
        signal,
        headers: {
            ...(await bearer()),
            Accept: 'application/json',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
    }).catch((error: unknown) => {
        throw signal?.aborted ? error : offline();
    });
    if (!response.ok) {
        throw problemOf(response.status, await response.text());
    }

    return (response.status === 204 ? undefined : await response.json()) as T;
}

async function post<T>(
    path: string,
    uri: string,
    fieldName: string,
    mimeType: string,
    parameters?: Record<string, string>,
): Promise<T> {
    const { status, body } = await new File(uri)
        .upload(API + path, {
            httpMethod: 'POST',
            uploadType: UploadType.MULTIPART,
            fieldName,
            mimeType,
            parameters,
            headers: { ...(await bearer()), Accept: 'application/json' },
        })
        .catch(() => {
            throw offline();
        });
    if (status < 200 || status > 299) {
        throw problemOf(status, body);
    }

    return JSON.parse(body) as T;
}

export interface Picked {
    uri: string;
    name: string;
    mime: string;
    size?: number;
}

/** A file sent with a question goes away together with its chat when that is a temporary one. */
export async function upload({ uri, name, mime, size }: Picked, withQuestion = false): Promise<FileCard> {
    if ((size ?? 0) > MAX_UPLOAD) {
        throw new Error(t('The file is larger than 50 MB.'));
    }
    const card = await post<FileCard>(
        '/files',
        uri,
        'file',
        mime,
        withQuestion ? { with_question: 'true' } : undefined,
    );
    // Files from the gallery come under the names of temporary copies.
    if (name && name !== card.name) {
        await send('PATCH', `/files/${card.uid}`, { name }).catch(() => undefined);

        return { ...card, name };
    }

    return card;
}

export async function hear(uri: string) {
    return (await post<{ text: string }>('/voice', uri, 'audio', 'audio/mp4')).text;
}

export function reason(error: unknown) {
    return error instanceof Error ? error.message : t('Something went wrong. Please try again.');
}
