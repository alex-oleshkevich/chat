import { Link, router, usePage } from '@inertiajs/react';
import {
    BellIcon,
    CircleHelpIcon,
    MessageSquareTextIcon,
    RepeatIcon,
    UsersIcon,
    WalletIcon,
    type LucideIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { Spinner } from '@/components/ui/spinner';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import { useVisible } from '@/lib/use-visible';
import { cn } from 'cn';

interface Notice {
    id: number;
    kind: 'answer' | 'ask' | 'loop' | 'money' | 'team';
    title: string;
    body: string;
    link: string;
    needs: boolean;
    is_new: boolean;
    created_at: number;
}

const ICONS: Record<Notice['kind'], LucideIcon> = {
    answer: MessageSquareTextIcon,
    ask: CircleHelpIcon,
    loop: RepeatIcon,
    money: WalletIcon,
    team: UsersIcon,
};

const MOST_SEEN = 8;
const REFRESH_EVERY = 60_000;

const pathOf = (link: string) => link.split(/[?#]/)[0];

export function useNews() {
    const pages = (usePage().props.sidebar?.news ?? []).map(pathOf);

    return { pages, about: (path: string) => pages.some((page) => page.startsWith(path)) };
}

export function NewsDot({ className }: { className?: string }) {
    return (
        <span
            role="img"
            aria-label={t('Something new')}
            className={cn('size-2 shrink-0 rounded-full bg-brand', className)}
        />
    );
}

/** Stands in the menu only while something is new or waits for the person. */
export function Bell() {
    const count = useNews().pages.length;
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<Notice[]>();

    async function read() {
        try {
            setItems((await send<{ items: Notice[] }>('GET', '/notices')).items);
        } catch (error) {
            toast.error(reason(error));
            setOpen(false);
        }
    }

    async function change(url: string) {
        try {
            await send('PUT', url);
            router.reload({ only: ['sidebar'] });
            await read();
        } catch (error) {
            toast.error(reason(error));
        }
    }

    if (count === 0 && !open) {
        return null;
    }

    const waiting = items?.filter((item) => item.needs) ?? [];
    const rest = items?.filter((item) => !item.needs) ?? [];
    const fresh = rest.filter((item) => item.is_new);
    const shown = rest.slice(0, Math.max(fresh.length, MOST_SEEN));

    return (
        <Popover
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (next) {
                    void read();
                }
            }}
        >
            <PopoverTrigger
                render={
                    <IconButton
                        label={t(':count new', { count })}
                        className="relative ms-auto pointer-coarse:size-11"
                    />
                }
            >
                <BellIcon />
                <span
                    aria-hidden
                    className="absolute end-0 top-0 grid h-4 min-w-4 place-items-center rounded-full bg-brand px-1 text-[10.5px] leading-none font-medium text-brand-foreground tabular-nums ring-2 ring-canvas pointer-coarse:end-1 pointer-coarse:top-1"
                >
                    {count}
                </span>
            </PopoverTrigger>
            <PopoverContent
                align="start"
                className="max-h-[min(34rem,75dvh,var(--available-height))] w-[min(24rem,calc(100vw-1.5rem))] gap-0 overflow-y-auto overscroll-contain p-2"
            >
                <header className="flex h-9 items-center justify-between gap-2 ps-2">
                    <PopoverTitle className="font-semibold">{t('What is new')}</PopoverTitle>
                    {fresh.length > 0 && (
                        <Button variant="ghost" size="sm" onClick={() => change('/notices')}>
                            {t('Mark all as read')}
                        </Button>
                    )}
                </header>
                {items === undefined && <Spinner className="mx-auto my-6" />}
                <ul>
                    {waiting.map((item) => (
                        <li key={item.id} className="mb-1.5 rounded-xl bg-attn-soft p-3">
                            <Words item={item} />
                            <div className="mt-2.5 flex flex-wrap gap-2">
                                <Button
                                    size="sm"
                                    nativeButton={false}
                                    render={<Link href={item.link} onClick={() => setOpen(false)} />}
                                >
                                    {t('Open')}
                                </Button>
                                <Button variant="outline" size="sm" onClick={() => change(`/notices/${item.id}`)}>
                                    {t('Not needed')}
                                </Button>
                            </div>
                        </li>
                    ))}
                    {shown.map((item) => (
                        <li key={item.id}>
                            <Link
                                href={item.link}
                                className="block rounded-lg px-2 py-2 hover:bg-muted"
                                onClick={() => setOpen(false)}
                            >
                                <Words item={item} />
                            </Link>
                        </li>
                    ))}
                </ul>
            </PopoverContent>
        </Popover>
    );
}

function Words({ item }: { item: Notice }) {
    const Icon = ICONS[item.kind];

    return (
        <span className="flex items-start gap-2.5">
            <Icon
                className={cn(
                    'mt-0.5 size-4 shrink-0',
                    item.needs ? 'text-attn' : item.is_new ? 'text-brand' : 'text-muted-foreground',
                )}
            />
            <span className="min-w-0 flex-1">
                <span className={cn('block wrap-anywhere', (item.needs || item.is_new) && 'font-medium')}>
                    {item.title}
                </span>
                {item.body && (
                    <span
                        className={cn(
                            'line-clamp-2 text-[13px] wrap-anywhere',
                            item.needs ? 'text-foreground/80' : 'text-muted-foreground',
                        )}
                    >
                        {item.body}
                    </span>
                )}
            </span>
            <time
                className={cn(
                    'text-[13px] whitespace-nowrap',
                    item.needs ? 'text-foreground/80' : 'text-muted-foreground',
                )}
            >
                {shortDate(item.created_at)}
            </time>
        </span>
    );
}

/** Keeps the news fresh in an open tab and marks as read what the person is looking at. */
export function NewsWatch() {
    const { url, props } = usePage();
    const signedIn = props.sidebar !== undefined;
    const { pages } = useNews();
    const count = pages.length;
    const visible = useVisible();
    const here = pathOf(url);
    const seen = visible && pages.includes(here);

    useEffect(() => {
        if (seen) {
            void send('PUT', `/notices?about=${encodeURIComponent(here)}`)
                .then(() => router.reload({ only: ['sidebar'] }))
                .catch(() => undefined);
        }
    }, [seen, here]);

    useEffect(() => {
        if (!signedIn || !visible) {
            return;
        }
        const refresh = () => navigator.onLine && router.reload({ only: ['sidebar'] });
        const timer = window.setInterval(refresh, REFRESH_EVERY);
        const worker = 'serviceWorker' in navigator ? navigator.serviceWorker : undefined;
        worker?.addEventListener('message', refresh);

        return () => {
            clearInterval(timer);
            worker?.removeEventListener('message', refresh);
        };
    }, [signedIn, visible]);

    useEffect(() => {
        if ('setAppBadge' in navigator && signedIn) {
            void (count > 0 ? navigator.setAppBadge(count) : navigator.clearAppBadge()).catch(() => undefined);
        }
    }, [signedIn, count]);

    return null;
}
