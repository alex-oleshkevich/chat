'use client';

import { Toaster as Sonner, type ToasterProps } from 'sonner';
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon } from 'lucide-react';

const Toaster = ({ ...props }: ToasterProps) => {
    return (
        <Sonner
            position="top-center"
            // Below the bar of the page, whose buttons must stay free.
            offset={{ top: 'calc(64px + env(safe-area-inset-top))' }}
            mobileOffset={{ top: 'calc(64px + env(safe-area-inset-top))', left: 64, right: 64 }}
            className="toaster group"
            icons={{
                success: <CircleCheckIcon className="size-4" />,
                info: <InfoIcon className="size-4" />,
                warning: <TriangleAlertIcon className="size-4" />,
                error: <OctagonXIcon className="size-4" />,
                loading: <Loader2Icon className="size-4 animate-spin" />,
            }}
            style={
                {
                    '--normal-bg': 'var(--popover)',
                    '--normal-text': 'var(--foreground)',
                    '--normal-border': 'var(--border)',
                    '--border-radius': 'var(--radius)',
                    fontFamily: 'inherit',
                } as React.CSSProperties
            }
            toastOptions={{
                classNames: {
                    toast: 'cn-toast',
                    actionButton: 'pointer-coarse:min-h-10 pointer-coarse:min-w-10',
                },
            }}
            {...props}
        />
    );
};

export { Toaster };
