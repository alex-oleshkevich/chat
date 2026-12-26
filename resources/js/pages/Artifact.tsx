import { Head, Link, usePage } from '@inertiajs/react';
import { MessageSquareIcon } from 'lucide-react';

import { Bar, Title } from '@/components/app-layout';
import { ArtifactView } from '@/components/artifact/artifact-view';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';
import type { OpenedArtifact } from '@/types';

export default function ArtifactPage({ opened }: { opened: OpenedArtifact }) {
    const { artifact } = opened;
    const { url } = usePage();
    const editing = artifact.kind === 'page' && url.includes('?edit=true');

    return (
        <>
            <Head title={artifact.title} />
            <Bar>
                <Title>
                    <Link href="/library" className="font-normal text-muted-foreground hover:text-foreground">
                        {t('Library')}
                    </Link>
                </Title>
                {artifact.chat_uid && (
                    <Button
                        variant="outline"
                        size="sm"
                        nativeButton={false}
                        render={<Link href={`/c/${artifact.chat_uid}`} />}
                    >
                        <MessageSquareIcon />
                        {t('Open the chat')}
                    </Button>
                )}
            </Bar>
            <div className="min-h-0 flex-1 md:px-3">
                <ArtifactView key={artifact.uid} uid={artifact.uid} initial={opened} editing={editing} />
            </div>
        </>
    );
}
