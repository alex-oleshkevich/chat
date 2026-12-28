import { Image, type ImageProps, type ImageSource } from 'expo-image';
import { useEffect, useState } from 'react';

import { API, bearer } from '@/lib/api';
import { useColors } from '@/lib/theme';

interface PictureProps extends Omit<ImageProps, 'source'> {
    uid: string;
    small?: boolean;
}

/** A picture of the person. It opens only with their token and then stays on the device. */
export function Picture({ uid, small, style, ...rest }: PictureProps) {
    const colors = useColors();
    const [source, setSource] = useState<ImageSource>();

    useEffect(() => {
        let gone = false;
        void bearer().then((headers) => {
            if (!gone) {
                const uri = `${API}/files/${uid}${small ? '?small=true' : ''}`;
                setSource({ uri, headers, cacheKey: `${uid}-${small ? 'small' : 'full'}` });
            }
        });

        return () => {
            gone = true;
        };
    }, [uid, small]);

    return <Image {...rest} source={source} transition={120} style={[{ backgroundColor: colors.fill }, style]} />;
}
