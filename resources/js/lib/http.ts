import { t } from '@/lib/i18n';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export async function send<T = void>(method: Method, url: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const token = /(?:^|; )XSRF-TOKEN=([^;]*)/.exec(document.cookie)?.[1] ?? '';

    const response = await fetch(url, {
        method,
        signal,
        headers: {
            Accept: 'application/json',
            'X-XSRF-TOKEN': decodeURIComponent(token),
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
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
        throw new Error(problem?.message ?? t('Something went wrong. Please try again.'));
    }

    return (response.status === 204 ? undefined : await response.json()) as T;
}

export function reason(error: unknown) {
    return error instanceof Error ? error.message : t('Something went wrong. Please try again.');
}
