import { AppBridge, PostMessageTransport, type McpUiHostContext } from '@modelcontextprotocol/ext-apps/app-bridge';
import { Link } from '@inertiajs/react';
import { CheckIcon, InfoIcon, MaximizeIcon, MinimizeIcon, PlugIcon, RefreshCwIcon, XIcon } from 'lucide-react';
import { useEffect, useEffectEvent, useRef, useState } from 'react';

import { AskDialog } from '@/components/chat/ask-card';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { reason, send } from '@/lib/http';
import { locale, t } from '@/lib/i18n';
import { usePreference } from '@/lib/storage';
import type { Ask, Connection, ScreenLink } from '@/types';
import { cn } from 'cn';

const LEAST_HEIGHT = 80;
const MOST_HEIGHT = 720;
const FIRST_HEIGHT = 320;
const OPENS_IN = 15_000;
// Screens built with React say they are ready one render before they listen, and what comes earlier is lost.
const LISTENS_IN = 300;

interface Opened {
    tool: string;
    input: Record<string, unknown>;
    result: Parameters<AppBridge['sendToolResult']>[0];
    host: string;
    domains: string[];
    connection: Connection;
    actions: { name: string; title: string; when: 'auto' | 'ask' | 'never' }[];
}

type Result = Awaited<ReturnType<NonNullable<AppBridge['oncalltool']>>>;

function context(): McpUiHostContext {
    return {
        theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
        displayMode: 'inline',
        availableDisplayModes: ['inline', 'fullscreen'],
        locale: locale(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        platform: 'web',
    };
}

export default function ServiceScreen({ link, base }: { link: ScreenLink; base: string }) {
    const frame = useRef<HTMLIFrameElement>(null);
    const [state, setState] = useState<'opening' | 'open' | 'closed'>('opening');
    const [opened, setOpened] = useState<Opened>();
    const [height, setHeight] = useState(link.height ?? FIRST_HEIGHT);
    const [wide, setWide] = useState(false);
    const [round, setRound] = useState(0);
    const [ask, setAsk] = useState<{ ask: Ask; decide: (allowed: boolean) => void }>();
    const [site, setSite] = useState<{ url: string; decide: (allowed: boolean) => void }>();
    const [mode, setMode] = usePreference<'screen' | 'text'>(`screens:${link.host}`, 'screen');
    const url = `${base}/screens/${encodeURIComponent(link.call_id)}`;

    const allowed = useEffectEvent((question: Ask) => {
        return new Promise<boolean>((resolve) =>
            setAsk({
                ask: question,
                decide: (yes) => {
                    setAsk(undefined);
                    resolve(yes);
                },
            }),
        );
    });
    const mayVisit = useEffectEvent((address: string) => {
        return new Promise<boolean>((resolve) =>
            setSite({
                url: address,
                decide: (yes) => {
                    setSite(undefined);
                    resolve(yes);
                },
            }),
        );
    });
    const measured = useEffectEvent((next: number) => {
        const fitted = Math.round(Math.min(MOST_HEIGHT, Math.max(LEAST_HEIGHT, next)));
        if (Math.abs(fitted - height) > 1) {
            setHeight(fitted);
        }
        if (link.height !== fitted) {
            void send('PUT', url, { height: fitted }).catch(() => undefined);
        }
    });

    useEffect(() => {
        const window = frame.current?.contentWindow;
        if (mode !== 'screen' || !window) {
            return;
        }
        let gone = false;
        let late = 0;
        let bridge: AppBridge | undefined;

        async function run() {
            const about = await send<Opened>('GET', url);
            if (gone || !window || !frame.current) {
                return;
            }
            setOpened(about);
            bridge = new AppBridge(
                null,
                { name: 'chat', version: '1' },
                { serverTools: {}, openLinks: {} },
                {
                    hostContext: context(),
                },
            );
            bridge.oncalltool = async ({ name, arguments: input }) => {
                const call = (yes: boolean) =>
                    send<{ ask?: Ask; result?: Result }>('POST', `${url}/calls`, {
                        tool: name,
                        arguments: input ?? {},
                        allowed: yes,
                    });
                const answer = await call(false);
                if (answer.ask && !(await allowed(answer.ask))) {
                    return { isError: true, content: [{ type: 'text', text: 'The person said no.' }] };
                }

                return (answer.ask ? await call(true) : answer).result as Result;
            };
            bridge.onopenlink = async ({ url: address }) => {
                if (!/^https?:\/\//.test(address) || !(await mayVisit(address))) {
                    return { isError: true };
                }
                open(address, '_blank', 'noopener,noreferrer');

                return {};
            };
            bridge.onrequestdisplaymode = async ({ mode: wanted }) => {
                setWide(wanted === 'fullscreen');

                return { mode: wanted === 'fullscreen' ? 'fullscreen' : 'inline' };
            };
            bridge.onsizechange = ({ height: next }) => next !== undefined && measured(next);
            bridge.oninitialized = () => {
                clearTimeout(late);
                setState('open');
                late = globalThis.window.setTimeout(() => {
                    void bridge?.sendToolInput({ arguments: about.input });
                    void bridge?.sendToolResult(about.result);
                }, LISTENS_IN);
            };
            await bridge.connect(new PostMessageTransport(window, window));
            frame.current.src = `${url}/raw`;
            late = globalThis.window.setTimeout(() => setState('closed'), OPENS_IN);
        }

        run().catch((error: unknown) => {
            if (!gone) {
                console.info('the screen of the service did not open:', reason(error));
                setState('closed');
            }
        });

        return () => {
            gone = true;
            clearTimeout(late);
            void bridge?.close();
        };
    }, [url, mode, round]);

    if (mode === 'text') {
        return (
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <PlugIcon className="size-3.5" />
                {t(':name has its own screen here.', { name: link.connection })}
                <button
                    type="button"
                    className="font-medium text-brand pointer-coarse:shrink-0 pointer-coarse:min-h-10 pointer-coarse:min-w-10"
                    onClick={() => setMode('screen')}
                >
                    {t('Show it')}
                </button>
            </p>
        );
    }

    return (
        <section
            aria-label={t('The screen of :name', { name: link.connection })}
            className={cn(
                'flex flex-col overflow-hidden rounded-2xl border bg-card',
                wide &&
                    'fixed top-[max(0.5rem,env(safe-area-inset-top))] bottom-2 right-[max(0.5rem,env(safe-area-inset-right))] left-[max(0.5rem,env(safe-area-inset-left))] z-50 shadow-float md:top-[max(1.5rem,env(safe-area-inset-top))] md:bottom-6 md:right-[max(1.5rem,env(safe-area-inset-right))] md:left-[max(1.5rem,env(safe-area-inset-left))]',
            )}
        >
            <header className="flex h-11 shrink-0 items-center gap-2 ps-4 pe-2">
                <PlugIcon className="size-4 text-muted-foreground" />
                <span className="truncate font-medium">{link.connection}</span>
                <span className="truncate text-[13px] text-muted-foreground">{t('screen of the service')}</span>
                <span className="flex-1" />
                <IconButton
                    label={t('Open it again')}
                    onClick={() => {
                        setState('opening');
                        setRound(round + 1);
                    }}
                >
                    <RefreshCwIcon />
                </IconButton>
                <IconButton label={wide ? t('Make smaller') : t('Full screen')} onClick={() => setWide(!wide)}>
                    {wide ? <MinimizeIcon /> : <MaximizeIcon />}
                </IconButton>
                {opened && <About opened={opened} onText={() => setMode('text')} />}
            </header>
            {state === 'closed' ? (
                <p role="status" className="px-4 pb-4 text-muted-foreground">
                    {t(':name did not send its screen. The answer in words is above.', { name: link.connection })}
                </p>
            ) : (
                <iframe
                    key={round}
                    ref={frame}
                    title={t('The screen of :name', { name: link.connection })}
                    sandbox="allow-scripts allow-forms"
                    referrerPolicy="no-referrer"
                    className={cn('w-full bg-white', state === 'opening' && 'animate-pulse bg-muted', wide && 'flex-1')}
                    style={wide ? undefined : { height }}
                />
            )}
            {ask && <AskDialog ask={ask.ask} onDecide={ask.decide} />}
            {site && (
                <Dialog open onOpenChange={(next) => !next && site.decide(false)}>
                    <DialogContent showCloseButton={false}>
                        <DialogTitle>{t('Open another site?')}</DialogTitle>
                        <DialogDescription>
                            {t('The link comes from the screen of :name. We add nothing to it.', {
                                name: link.connection,
                            })}
                        </DialogDescription>
                        <p className="max-h-40 overflow-y-auto font-medium wrap-anywhere">{site.url}</p>
                        <div className="flex gap-2">
                            <Button onClick={() => site.decide(true)}>{t('Open in a new tab')}</Button>
                            <Button variant="outline" onClick={() => site.decide(false)}>
                                {t('Do not open')}
                            </Button>
                        </div>
                    </DialogContent>
                </Dialog>
            )}
        </section>
    );
}

function About({ opened, onText }: { opened: Opened; onText: () => void }) {
    const { connection, host, domains, actions } = opened;
    const when = { auto: t('at once'), ask: t('after your yes'), never: t('may not') };

    return (
        <Popover>
            <PopoverTrigger
                render={
                    <IconButton label={t('About this screen')}>
                        <InfoIcon />
                    </IconButton>
                }
            />
            <PopoverContent
                align="end"
                className="max-h-[min(70dvh,var(--available-height))] w-84 max-w-[calc(100vw-24px)] gap-4 overflow-y-auto p-5"
            >
                <p className="text-[14px] text-muted-foreground">
                    {t('It is drawn by :name (:host), not by this app. That is why it looks its own way.', {
                        name: connection.name,
                        host,
                    })}
                </p>
                <div>
                    <h3 className="mb-1.5 font-medium">{t('What it sees')}</h3>
                    <ul className="flex flex-col gap-1.5 text-[14px]">
                        <li className="flex gap-2">
                            <CheckIcon className="mt-0.5 size-4 shrink-0 text-brand" />
                            {t('What was asked from it in this answer')}
                        </li>
                        <li className="flex gap-2 text-muted-foreground">
                            <XIcon className="mt-0.5 size-4 shrink-0" />
                            {t('Your chats, files and memory')}
                        </li>
                        <li className="flex gap-2 text-muted-foreground">
                            <XIcon className="mt-0.5 size-4 shrink-0" />
                            {domains.length > 0
                                ? t('The internet, except :list', { list: domains.join(', ') })
                                : t('The internet')}
                        </li>
                    </ul>
                </div>
                <div>
                    <h3 className="mb-1.5 font-medium">{t('What it can do')}</h3>
                    <ul className="flex flex-col gap-1.5 text-[14px]">
                        {actions.slice(0, 12).map((action) => (
                            <li key={action.name} className="flex justify-between gap-3">
                                <span className="truncate first-letter:uppercase">{action.title}</span>
                                <span className="shrink-0 text-muted-foreground">{when[action.when]}</span>
                            </li>
                        ))}
                        <li className="flex justify-between gap-3 text-muted-foreground">
                            <span>{t('Write in the chat for you')}</span>
                            <span>{when.never}</span>
                        </li>
                    </ul>
                </div>
                <div className="flex flex-col gap-1">
                    <Button variant="outline" onClick={onText}>
                        {t('Show only the text')}
                    </Button>
                    <Button
                        variant="ghost"
                        nativeButton={false}
                        render={<Link href={`/connections?open=${connection.uid}`} />}
                    >
                        {t('Set up the connection')}
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
