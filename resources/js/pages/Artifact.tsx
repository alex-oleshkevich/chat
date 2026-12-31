import { Head, Link, router, usePage } from '@inertiajs/react';
import { MessageSquareIcon } from 'lucide-react';
import { useState } from 'react';

import { ArtifactView } from '@/components/artifact/artifact-view';
import { Back } from '@/components/back';
import { Button } from '@/components/ui/button';
import { cameFrom } from '@/lib/came-from';
import { t } from '@/lib/i18n';
import { isInsideApp } from '@/lib/installed';
import { useWide } from '@/lib/use-wide';
import type { OpenedArtifact } from '@/types';

export default function ArtifactPage({ opened }: { opened: OpenedArtifact }) {
    const { artifact } = opened;
    const { url } = usePage();
    const [unsaved, setUnsaved] = useState(false);
    const editing = artifact.kind === 'page' && url.includes('?edit=true');
    const chat = artifact.chat_uid && `/c/${artifact.chat_uid}`;
    const withChat = useWide() && chat;

    return (
        <>
            <Head title={artifact.title} />
            <ArtifactView
                key={artifact.uid}
                uid={artifact.uid}
                initial={opened}
                editing={editing}
                hideTitle={isInsideApp}
                lead={
                    <>
                        <Back unsaved={unsaved} />
                        {chat && !cameFrom().startsWith(chat) && (
                            <Button
                                variant="outline"
                                size="sm"
                                nativeButton={false}
                                render={<Link href={withChat ? `${chat}?artifact=${artifact.uid}` : chat} />}
                            >
                                <MessageSquareIcon />
                                <span className="max-sm:sr-only">{t('Open the chat')}</span>
                            </Button>
                        )}
                    </>
                }
                onWhole={withChat ? () => router.visit(`${chat}?artifact=${artifact.uid}&edit=true`) : undefined}
                onUnsaved={setUnsaved}
            />
        </>
    );
}
