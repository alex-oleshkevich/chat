import type { ComponentProps } from 'react';

import { Button } from '@/components/ui/button';

interface IconButtonProps extends ComponentProps<typeof Button> {
    label: string;
}

export function IconButton({ label, size = 'icon-sm', variant = 'ghost', ...props }: IconButtonProps) {
    return <Button aria-label={label} title={label} size={size} variant={variant} {...props} />;
}
