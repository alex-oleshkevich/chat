import { Head, router, usePage, usePoll } from '@inertiajs/react';
import { DownloadIcon, EyeOffIcon } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';

import { ArtifactBody } from '@/components/artifact/body';
import { CardView, Sound } from '@/components/cards';
import type { Card } from '@/components/cards/types';
import { FileChip } from '@/components/chat/attachments';
import { Bubble } from '@/components/chat/bubble';
import { Markdown } from '@/components/chat/markdown';
import { ArtifactCards } from '@/components/chat/produced';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Toaster } from '@/components/ui/sonner';
import { Spinner } from '@/components/ui/spinner';
import { reason, send } from '@/lib/http';
import { shortDate, t, tn } from '@/lib/i18n';
import type { Artifact, ArtifactLink, FileCard, Message } from '@/types';

interface Shown extends Pick<
    Message,
    'id' | 'role' | 'content' | 'author' | 'model_name' | 'created_at' | 'files' | 'sources' | 'artifacts'
> {
    hidden_files: number;
    /** A report on a research, which may link only to its sources. */
    is_report: boolean;
    cards: Card[];
}

interface GuestProps {
    token: string;
    chat: { title: string; live: boolean; updated_at: number };
    messages: Shown[];
}

type Opened = Pick<Artifact, 'uid' | 'title' | 'kind' | 'content'>;

const REFRESH = 8000;

export default function Guest({ token, chat, messages }: GuestProps) {
    const { name, user } = usePage().props;
    const [opened, setOpened] = useState<Opened>();
    const base = `/t/${token}`;

    async function open(link: ArtifactLink) {
        setOpened(await send<Opened>('GET', `${base}/artifacts/${link.uid}`));
    }

    return (
        <div className="flex min-h-(--full) flex-col bg-background">
            <Head title={chat.title}>
                <meta name="robots" content="noindex" />
            </Head>
            {chat.live && <Fresh />}
            <header className="sticky top-[env(safe-area-inset-top)] z-10 flex min-h-14 items-center gap-3 bg-background/95 px-4 md:px-8">
                <div className="min-w-0 flex-1 py-2">
                    <h1 className="truncate text-[15px] font-semibold tracking-tight">{chat.title}</h1>
                    <p className="truncate text-[13px] text-muted-foreground">
                        {chat.live
                            ? t('A shared chat, new messages show up here')
                            : t('A copy of a chat from :date', { date: shortDate(chat.updated_at) })}
                    </p>
                </div>
                {user ? (
                    <Continue base={base} />
                ) : (
                    <Button size="sm" nativeButton={false} render={<a href={`${base}/enter`} />}>
                        {t('Continue this chat')}
                    </Button>
                )}
            </header>
            <main className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-7 px-4 pt-4 pb-16">
                {messages.map((message) =>
                    message.role === 'user' ? (
                        <article key={message.id} className="flex flex-col items-end gap-1.5">
                            {message.author && (
                                <span className="text-[13px] text-muted-foreground">{message.author}</span>
                            )}
                            <Files files={message.files} base={base} />
                            {message.hidden_files > 0 && (
                                <p className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                                    <EyeOffIcon className="size-3.5" />
                                    {tn(message.hidden_files, ':count file is hidden', ':count files are hidden')}
                                </p>
                            )}
                            {message.content && <Bubble text={message.content} />}
                        </article>
                    ) : (
                        <article key={message.id} className="flex flex-col gap-2">
                            {message.content && (
                                <Markdown
                                    text={message.content}
                                    growing={false}
                                    links={
                                        message.is_report
                                            ? message.sources.map((source) => source.url).join('\n')
                                            : undefined
                                    }
                                />
                            )}
                            <Files files={message.files} base={base} />
                            {message.cards.map((card, index) => (
                                <CardView key={index} card={card} files={`${base}/files`} />
                            ))}
                            <ArtifactCards links={message.artifacts} onOpen={open} />
                            {message.sources.length > 0 && (
                                <ol className="flex flex-col gap-0.5 text-[13px] text-muted-foreground">
                                    {message.sources.map((source) => (
                                        <li key={source.number} className="truncate pointer-coarse:leading-10">
                                            {source.number}.{' '}
                                            <a
                                                href={source.url}
                                                target="_blank"
                                                rel="noreferrer nofollow"
                                                className="hover:text-foreground pointer-coarse:py-3"
                                            >
                                                {source.title}
                                            </a>
                                        </li>
                                    ))}
                                </ol>
                            )}
                            <p className="text-[13px] text-muted-foreground">{message.model_name}</p>
                        </article>
                    ),
                )}
            </main>
            <footer className="px-4 py-3 text-center text-xs text-muted-foreground">
                {t('A person shared this chat made with :name. Models make mistakes, check what matters.', { name })}
            </footer>
            {opened && (
                <Dialog open onOpenChange={(next) => !next && setOpened(undefined)}>
                    <DialogContent className="flex h-[min(92dvh,var(--tall))] flex-col gap-3 p-3 sm:max-w-(--widest)">
                        <header className="flex items-center gap-3 pe-10">
                            <DialogTitle className="min-w-0 flex-1 truncate ps-2 text-sm">{opened.title}</DialogTitle>
                            <Button
                                variant="outline"
                                size="sm"
                                nativeButton={false}
                                render={<a href={`${base}/artifacts/${opened.uid}/download`} download />}
                            >
                                <DownloadIcon />
                                {t('Download')}
                            </Button>
                        </header>
                        <div className="min-h-0 flex-1">
                            <ArtifactBody artifact={opened} raw={`${base}/artifacts/${opened.uid}/raw`} />
                        </div>
                    </DialogContent>
                </Dialog>
            )}
            <Toaster />
        </div>
    );
}

function Continue({ base }: { base: string }) {
    const [busy, setBusy] = useState(false);
    const [client_id] = useState(() => crypto.randomUUID());

    async function take() {
        setBusy(true);
        try {
            const { uid } = await send<{ uid: string }>('POST', base, { client_id });
            router.visit(`/c/${uid}`);
        } catch (error) {
            toast.error(reason(error));
            setBusy(false);
        }
    }

    return (
        <Button size="sm" disabled={busy} onClick={take}>
            {busy && <Spinner />}
            {t('Continue this chat')}
        </Button>
    );
}

function Fresh() {
    usePoll(REFRESH, { only: ['chat', 'messages'] });

    return null;
}

function Files({ files, base }: { files: FileCard[]; base: string }) {
    return files.map((file) => {
        const url = `${base}/files/${file.uid}`;
        switch (file.kind) {
            case 'image':
                return (
                    <a key={file.uid} href={url} target="_blank" rel="noreferrer">
                        <img
                            src={`${url}?small=true`}
                            alt={file.name}
                            width={file.width ?? undefined}
                            height={file.height ?? undefined}
                            className="h-auto max-h-[60dvh] w-auto max-w-full rounded-2xl bg-muted"
                        />
                    </a>
                );
            case 'video':
                return <video key={file.uid} src={url} controls className="max-h-[60dvh] rounded-2xl" />;
            case 'audio':
                return <Sound key={file.uid} src={url} name={file.name.replace(/\.\w+$/, '')} />;
            default:
                return (
                    <a key={file.uid} href={url} target="_blank" rel="noreferrer">
                        <FileChip file={file} />
                    </a>
                );
        }
    });
}
