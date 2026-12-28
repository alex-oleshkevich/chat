import { useLocalSearchParams } from 'expo-router';

import { NewChat } from '@/components/new-chat';
import { useMe } from '@/lib/session';

export default function New() {
    const { data: me } = useMe();
    const { folder, file, name } = useLocalSearchParams<{ folder?: string; file?: string; name?: string }>();

    return (
        me && (
            <NewChat
                key={`${folder}-${file}`}
                me={me}
                folderId={folder ? Number(folder) : null}
                file={file ? { uid: file, name: name ?? '' } : undefined}
            />
        )
    );
}
