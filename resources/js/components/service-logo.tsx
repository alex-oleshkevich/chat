import { useState } from 'react';

import { serviceIcon } from '@/lib/connections';
import { cn } from 'cn';

interface ServiceLogoProps {
    /** The kind of the service. Its icon is shown when there is no logo. */
    icon: string;
    logo?: string;
    small?: boolean;
}

export function ServiceLogo({ icon, logo, small = false }: ServiceLogoProps) {
    const [missing, setMissing] = useState(false);
    const Icon = serviceIcon(icon);
    const drawn = logo !== undefined && !missing;

    return (
        <span
            className={cn(
                'grid shrink-0 place-items-center overflow-hidden',
                small ? 'size-6 rounded-md' : 'size-9.5 rounded-xl',
                // Many logos are black, so they need white behind them in the dark theme too.
                drawn ? 'bg-white shadow-hairline' : 'bg-accent',
            )}
        >
            {drawn ? (
                <img
                    src={logo}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className={cn('object-contain', small ? 'size-4 rounded-[3px]' : 'size-6.5 rounded-md')}
                    onError={() => setMissing(true)}
                />
            ) : (
                <Icon className={small ? 'size-4 text-muted-foreground' : 'size-4.5'} />
            )}
        </span>
    );
}
