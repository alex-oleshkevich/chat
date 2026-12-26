import { Head, Link, router } from '@inertiajs/react';
import { BellIcon, CheckIcon, InboxIcon, RepeatIcon, UsersIcon, WalletIcon, type LucideIcon } from 'lucide-react';
import { useEffect } from 'react';
import { toast } from 'sonner';

import { Bar, Title } from '@/components/app-layout';
import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';
import { cn } from 'cn';

interface Item {
    id: number;
    kind: 'ask' | 'loop' | 'money' | 'team';
    title: string;
    body: string;
    link: string;
    reference: string | null;
    needs: boolean;
    is_new: boolean;
    created_at: number;
}

const ICONS: Record<Item['kind'], LucideIcon> = {
    ask: InboxIcon,
    loop: RepeatIcon,
    money: WalletIcon,
    team: UsersIcon,
};

export default function Inbox({ items }: { items: Item[] }) {
    const waiting = items.filter((item) => item.needs);
    const rest = items.filter((item) => !item.needs);

    useEffect(() => {
        void send('PUT', '/inbox').then(() => router.reload({ only: ['sidebar'] }));
    }, []);

    return (
        <>
            <Head title={t('Inbox')} />
            <Bar>
                <Title>{t('Inbox')}</Title>
                <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<Link href="/settings/notifications" />}
                >
                    <BellIcon />
                    {t('Notifications')}
                </Button>
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-6">
                {items.length === 0 ? (
                    <div className="mx-auto mt-[12dvh] flex max-w-sm flex-col items-center gap-3 text-center">
                        <InboxIcon className="size-8 text-muted-foreground" />
                        <h2 className="text-lg font-semibold tracking-tight">{t('Nothing here yet')}</h2>
                        <p className="text-muted-foreground">
                            {t('Results of loops and questions that need your decision will come here.')}
                        </p>
                    </div>
                ) : (
                    <div className="grid max-w-6xl gap-x-10 gap-y-9 lg:grid-cols-[1fr_22rem]">
                        <section>
                            <h2 className="mb-3 text-base font-semibold tracking-tight">
                                {t('Waiting for your decision')}
                            </h2>
                            {waiting.length === 0 && (
                                <p className="flex items-center gap-2 text-muted-foreground">
                                    <CheckIcon className="size-4 text-brand" />
                                    {t('Everything is decided.')}
                                </p>
                            )}
                            <ul className="flex flex-col gap-3.5">
                                {waiting.map((item) => (
                                    <Decision key={item.id} item={item} />
                                ))}
                            </ul>
                        </section>
                        <section>
                            <h2 className="mb-1 text-base font-semibold tracking-tight">{t('The rest')}</h2>
                            <ul className="divide-y">
                                {rest.map((item) => {
                                    const Icon = ICONS[item.kind];

                                    return (
                                        <li key={item.id}>
                                            <Link
                                                href={item.link}
                                                className="-mx-2 flex items-start gap-3 rounded-lg px-2 py-2.5 hover:bg-muted"
                                            >
                                                <Icon
                                                    className={cn(
                                                        'mt-0.5 size-4 shrink-0',
                                                        item.is_new ? 'text-brand' : 'text-muted-foreground',
                                                    )}
                                                />
                                                <span className="min-w-0 flex-1">
                                                    <span className={cn('block', item.is_new && 'font-medium')}>
                                                        {item.title}
                                                    </span>
                                                    <span className="line-clamp-2 text-[13px] text-muted-foreground">
                                                        {item.body}
                                                    </span>
                                                </span>
                                                <time className="text-[13px] whitespace-nowrap text-muted-foreground">
                                                    {shortDate(item.created_at)}
                                                </time>
                                            </Link>
                                        </li>
                                    );
                                })}
                            </ul>
                            <p className="mt-4 text-[13px] text-muted-foreground">
                                {t('Loops without changes do not come here.')}
                            </p>
                        </section>
                    </div>
                )}
            </div>
        </>
    );
}

function Decision({ item }: { item: Item }) {
    const [subject, number] = item.reference?.split(':') ?? [];

    async function act(method: 'POST' | 'PUT', url: string, body?: unknown) {
        try {
            await send(method, url, body);
            router.reload();
        } catch (error) {
            toast.error(reason(error));
        }
    }

    return (
        <li className="rounded-2xl border bg-card p-5">
            <header className="flex items-start justify-between gap-3">
                <h3 className="text-base font-semibold tracking-tight">{item.title}</h3>
                <Pill tone="attn">{t('Needs you')}</Pill>
            </header>
            <p className="mt-0.5 text-[13px] text-muted-foreground">{shortDate(item.created_at)}</p>
            {item.body && <p className="mt-3 wrap-anywhere whitespace-pre-wrap">{item.body}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
                {subject === 'limit' ? (
                    <>
                        <Button onClick={() => act('PUT', `/limit-requests/${number}`, { granted: true })}>
                            {t('Raise the limit')}
                        </Button>
                        <Button
                            variant="outline"
                            onClick={() => act('PUT', `/limit-requests/${number}`, { granted: false })}
                        >
                            {t('Leave as it is')}
                        </Button>
                    </>
                ) : (
                    <>
                        <Button nativeButton={false} render={<Link href={item.link} />}>
                            {t('Open')}
                        </Button>
                        <Button variant="outline" onClick={() => act('PUT', `/inbox/${item.id}`)}>
                            {t('Later is fine')}
                        </Button>
                    </>
                )}
            </div>
        </li>
    );
}
