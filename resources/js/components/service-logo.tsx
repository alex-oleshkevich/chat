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
                small ? 'size-5 rounded-[5px]' : 'size-8 rounded-[9px]',
                // Many logos are black, so in the dark theme they need white behind them.
                drawn ? 'dark:bg-white' : 'bg-accent',
            )}
        >
            {drawn ? (
                <img
                    src={logo}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    className={cn('object-contain', small ? 'size-4.5 rounded-[4px]' : 'size-7 rounded-[7px]')}
                    onError={() => setMissing(true)}
                />
            ) : (
                <Icon className={small ? 'size-3.5 text-muted-foreground' : 'size-4.5'} />
            )}
        </span>
    );
}
