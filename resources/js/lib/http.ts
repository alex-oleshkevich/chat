import { t } from '@/lib/i18n';
import type { FileCard } from '@/types';

const MAX_UPLOAD = 50 * 1024 * 1024;

/** The plan or the monthly stop of an own key is used up. */
export class OverError extends Error {}

/** The server heard the request and said no. */
export class RefusedError extends Error {
    constructor(
        message: string,
        readonly status: number,
    ) {
        super(message);
    }
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** A file comes as a Blob. With `keepalive` the request outlives the page, for bodies up to 64 KB. */
export async function send<T = void>(
    method: Method,
    url: string,
    body?: unknown,
    signal?: AbortSignal,
    keepalive = false,
): Promise<T> {
    const json = body !== undefined && !(body instanceof FormData);
    const token = /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '';

    const response = await fetch(url, {
        method,
        signal,
        keepalive,
        headers: {
            Accept: 'application/json',
            'X-XSRF-TOKEN': decodeURIComponent(token),
            ...(json ? { 'Content-Type': 'application/json' } : {}),
        },
        body: json ? JSON.stringify(body) : (body as FormData | undefined),
    }).catch((error: unknown) => {
        if (signal?.aborted) {
            throw error;
        }
        throw new Error(t('No connection. Check the internet and try again.'));
    });

    if (response.status === 401 || response.status === 419) {
        location.reload();
    }
    if (!response.ok) {
        const problem = (await response.json().catch(() => null)) as { message?: string } | null;
        const message = problem?.message ?? t('Something went wrong. Please try again.');
        throw response.status === 402 ? new OverError(message) : new RefusedError(message, response.status);
    }

    if (response.headers.get('content-type') === 'application/octet-stream') {
        return (await response.blob()) as T;
    }

    return (response.status === 204 ? undefined : await response.json()) as T;
}

/**
 * A broken connection does not tell whether the question arrived, so it is sent once more: the server knows it by its id.
 * A page that is closing breaks its requests too, and it is gone before the second try.
 */
export async function sendQuestion<T = void>(
    url: string,
    question: { client_id: string; [field: string]: unknown },
): Promise<T> {
    try {
        return await send<T>('POST', url, question);
    } catch (error) {
        if (error instanceof RefusedError || error instanceof OverError) {
            throw error;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));

        return send<T>('POST', url, question);
    }
}

export function reason(error: unknown) {
    return error instanceof Error ? error.message : t('Something went wrong. Please try again.');
}

export async function upload(file: File, parent?: string, withQuestion = false): Promise<FileCard> {
    if (file.size > MAX_UPLOAD) {
        throw new Error(t('The file is larger than 50 MB.'));
    }
    const form = new FormData();
    form.set('file', file);
    if (parent) {
        form.set('parent', parent);
    }
    if (withQuestion) {
        form.set('with_question', 'true');
    }

    return send<FileCard>('POST', '/files', form);
}
