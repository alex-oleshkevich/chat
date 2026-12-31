import { Head, Link } from '@inertiajs/react';

import { Bar, Title } from '@/components/app-layout';
import { Button } from '@/components/ui/button';
import { patchChat, restoreChat } from '@/lib/chat-actions';
import { shortDate, t } from '@/lib/i18n';
import type { ChatItem } from '@/types';

export default function Archive({ archived, trashed }: { archived: ChatItem[]; trashed: ChatItem[] }) {
    return (
        <>
            <Head title={t('Archive')} />
            <Bar>
                <Title>{t('Archive')}</Title>
            </Bar>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-10 md:px-6">
                <div className="flex max-w-3xl flex-col gap-8">
                    {archived.length === 0 && trashed.length === 0 && (
                        <p className="text-muted-foreground">{t('Archived and deleted chats appear here.')}</p>
                    )}
                    {archived.length > 0 && (
                        <ul className="divide-y">
                            {archived.map((chat) => (
                                <li key={chat.uid} className="flex items-center gap-3 py-2">
                                    <Link
                                        href={`/c/${chat.uid}`}
                                        className="min-w-0 flex-1 truncate font-medium pointer-coarse:leading-11"
                                    >
                                        {chat.title}
                                    </Link>
                                    <time className="text-[13px] text-muted-foreground">
                                        {shortDate(chat.updated_at)}
                                    </time>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        onClick={() => patchChat(chat, { archived: false })}
                                    >
                                        {t('Return')}
                                    </Button>
                                </li>
                            ))}
                        </ul>
                    )}
                    {trashed.length > 0 && (
                        <section>
                            <h2 className="text-base font-semibold tracking-tight">{t('Deleted')}</h2>
                            <p className="text-muted-foreground">{t('Gone forever after 30 days.')}</p>
                            <ul className="mt-2 divide-y">
                                {trashed.map((chat) => (
                                    <li key={chat.uid} className="flex items-center gap-3 py-2">
                                        <span className="min-w-0 flex-1 truncate">{chat.title}</span>
                                        <time className="text-[13px] text-muted-foreground">
                                            {shortDate(chat.updated_at)}
                                        </time>
                                        <Button variant="outline" size="sm" onClick={() => restoreChat(chat)}>
                                            {t('Restore')}
                                        </Button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                </div>
            </div>
        </>
    );
}
