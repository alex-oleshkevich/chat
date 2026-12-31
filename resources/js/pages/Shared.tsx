import { Head, usePage } from '@inertiajs/react';
import { DownloadIcon } from 'lucide-react';

import { ArtifactBody } from '@/components/artifact/body';
import { Button } from '@/components/ui/button';
import { t } from '@/lib/i18n';
import type { Artifact } from '@/types';

interface SharedPage {
    token: string;
    artifact: Pick<Artifact, 'title' | 'kind' | 'content'>;
}

export default function Shared({ token, artifact }: SharedPage) {
    const { name, user } = usePage().props;
    const format = { document: 'pdf', sheet: 'xlsx' }[artifact.kind as string] ?? '';

    return (
        <div className="flex h-(--full) flex-col bg-canvas">
            <Head title={artifact.title}>
                <meta name="robots" content="noindex" />
            </Head>
            <header className="flex h-14 shrink-0 items-center gap-3 px-4">
                <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold tracking-tight">{artifact.title}</h1>
                <Button
                    variant="outline"
                    size="sm"
                    nativeButton={false}
                    render={<a href={`/s/${token}/download?format=${format}`} download />}
                >
                    <DownloadIcon />
                    {t('Download')}
                </Button>
                {!user && (
                    <Button size="sm" nativeButton={false} render={<a href="/register" />}>
                        {t('Make your own')}
                    </Button>
                )}
            </header>
            <main className="flex min-h-0 flex-1 px-3">
                <ArtifactBody artifact={artifact} raw={`/s/${token}/raw`} />
            </main>
            <footer className="px-4 py-2 text-center text-xs text-muted-foreground">
                {t('A person shared this page. It was made with :name and is not checked by us.', { name })}
            </footer>
        </div>
    );
}
