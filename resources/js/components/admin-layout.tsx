import { Link, router, usePage } from '@inertiajs/react';
import {
    ActivityIcon,
    ChartColumnIcon,
    KeyRoundIcon,
    LayoutDashboardIcon,
    LogOutIcon,
    MenuIcon,
    PlugIcon,
    ShieldIcon,
    SparklesIcon,
    TrendingUpIcon,
    UsersIcon,
    WalletIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';

import { IconButton } from '@/components/icon-button';
import { Monogram } from '@/components/sidebar';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { Toaster } from '@/components/ui/sonner';
import { t } from '@/lib/i18n';
import { cn } from 'cn';

const sections = () => [
    { href: '/admin', icon: ActivityIcon, name: t('Overview') },
    { href: '/admin/accounts', icon: UsersIcon, name: t('Customers') },
    { href: '/admin/plans', icon: WalletIcon, name: t('Plans') },
    { href: '/admin/profit', icon: TrendingUpIcon, name: t('Profit') },
    { href: '/admin/spending', icon: ChartColumnIcon, name: t('Spending') },
    { href: '/admin/models', icon: SparklesIcon, name: t('Models') },
    { href: '/admin/cards', icon: LayoutDashboardIcon, name: t('Cards') },
    { href: '/admin/connections', icon: PlugIcon, name: t('Connections') },
    { href: '/admin/services', icon: KeyRoundIcon, name: t('Service logins') },
    { href: '/admin/staff', icon: ShieldIcon, name: t('Staff') },
];

export function AdminLayout({ children }: { children: ReactNode }) {
    const { url, props } = usePage();
    const [drawer, setDrawer] = useState(false);
    const [drawerUrl, setDrawerUrl] = useState(url);
    if (drawerUrl !== url) {
        setDrawerUrl(url);
        setDrawer(false);
    }
    const path = url.split('?')[0];

    const menu = (
        <div className="flex h-full flex-col gap-5 px-3 pt-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pointer-coarse:overflow-y-auto">
            <p className="flex items-center gap-2.5 px-2 font-semibold tracking-tight">
                <img src="/favicon.svg" alt="" width={24} height={24} className="rounded-md dark:invert" />
                {props.name}
                <span className="font-normal text-muted-foreground">{t('Admin')}</span>
            </p>
            <nav aria-label={t('Sections')} className="flex flex-1 flex-col gap-0.5">
                {sections().map(({ href, icon: Icon, name }) => {
                    const open = href === '/admin' ? path === href : path.startsWith(href);

                    return (
                        <Link
                            key={href}
                            href={href}
                            prefetch
                            aria-current={open ? 'page' : undefined}
                            className={cn(
                                'flex h-9 items-center gap-2.5 rounded-[9px] px-2.5 hover:bg-hover pointer-coarse:h-11 [&>svg]:size-4 [&>svg]:text-muted-foreground',
                                open && 'bg-hover font-medium',
                            )}
                        >
                            <Icon />
                            {name}
                        </Link>
                    );
                })}
            </nav>
            {props.admin && (
                <div className="flex items-center gap-2 px-2">
                    <Monogram name={props.admin.name} round />
                    <span className="min-w-0 flex-1 truncate font-medium">{props.admin.name}</span>
                    <IconButton label={t('Sign out')} onClick={() => router.post('/admin/logout')}>
                        <LogOutIcon />
                    </IconButton>
                </div>
            )}
        </div>
    );

    return (
        <div className="flex h-(--full)">
            <aside aria-label={t('Menu')} className="hidden w-58 shrink-0 md:block">
                {menu}
            </aside>
            <main className="min-w-0 flex-1 overflow-y-auto bg-background md:my-2 md:me-2 md:rounded-2xl md:shadow-hairline">
                <IconButton
                    label={t('Menu')}
                    size="icon-lg"
                    className="mt-2 ms-2 md:hidden"
                    onClick={() => setDrawer(true)}
                >
                    <MenuIcon />
                </IconButton>
                <div className="mx-auto max-w-6xl px-4 pb-16 md:px-8">{children}</div>
            </main>
            <Sheet open={drawer} onOpenChange={setDrawer}>
                <SheetContent side="left" showCloseButton={false} className="w-[min(86vw,18rem)] bg-canvas p-0">
                    <SheetTitle className="sr-only">{t('Menu')}</SheetTitle>
                    {menu}
                </SheetContent>
            </Sheet>
            <Toaster />
        </div>
    );
}

export function AdminHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
    return (
        <header className="flex min-h-18 flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
            <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
            <div className="flex flex-wrap items-center gap-2">{children}</div>
        </header>
    );
}
