import { Head, Link, router } from '@inertiajs/react';
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';

import { IconButton } from '@/components/icon-button';
import { SectionHead, Sectioned } from '@/components/section-nav';
import { useMySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { reason, send } from '@/lib/http';
import { shortDate, t } from '@/lib/i18n';

const MOST_LETTERS = 300;

interface Fact {
    id: number;
    text: string;
    chat_uid: string | null;
    updated_at: number;
}

async function attempt(work: Promise<unknown>) {
    try {
        await work;
        router.reload({ only: ['facts', 'on'] });
    } catch (error) {
        toast.error(reason(error));
    }
}

export default function Memory({ facts, on }: { facts: Fact[]; on: boolean }) {
    const [editing, setEditing] = useState<number>();

    function add(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const form = event.currentTarget;
        const text = new FormData(form).get('text') as string;
        void attempt(send('POST', '/settings/memory', { text }));
        form.reset();
    }

    return (
        <Sectioned title={t('Settings')} sections={useMySections()}>
            <Head title={t('Memory')} />
            <div className="max-w-2xl">
                <SectionHead title={t('Memory')}>
                    <label className="flex items-center gap-2.5">
                        {t('Remember')}
                        <Switch
                            checked={on}
                            onCheckedChange={(next) => attempt(send('PUT', '/settings/memory', { on: next }))}
                        />
                    </label>
                </SectionHead>
                <p className="-mt-1 mb-5 text-muted-foreground">
                    {t(
                        'Everything the models remember about you is here. A new line appears when you add it or ask to remember something in a chat. Shared chats never see this list.',
                    )}
                </p>
                <form className="mb-4 flex gap-2" onSubmit={add}>
                    <Input
                        name="text"
                        required
                        maxLength={MOST_LETTERS}
                        dir="auto"
                        aria-label={t('What to remember')}
                        placeholder={t('For example: prices in euros, answers without exclamation marks')}
                    />
                    <Button type="submit" className="h-10">
                        <PlusIcon />
                        {t('Add')}
                    </Button>
                </form>
                <ul className="divide-y">
                    {facts.map((fact) =>
                        editing === fact.id ? (
                            <li key={fact.id} className="py-2.5">
                                <form
                                    className="flex gap-2"
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        const text = new FormData(event.currentTarget).get('text');
                                        setEditing(undefined);
                                        void attempt(send('PUT', `/settings/memory/${fact.id}`, { text }));
                                    }}
                                >
                                    <Input
                                        name="text"
                                        autoFocus
                                        required
                                        maxLength={MOST_LETTERS}
                                        dir="auto"
                                        aria-label={t('What to remember')}
                                        defaultValue={fact.text}
                                    />
                                    <Button type="submit" className="h-10">
                                        {t('Save')}
                                    </Button>
                                </form>
                            </li>
                        ) : (
                            <li key={fact.id} className="flex items-center gap-2 py-2.5">
                                <p dir="auto" className="min-w-0 flex-1 wrap-anywhere">
                                    {fact.text}
                                    {fact.chat_uid && (
                                        <Link
                                            href={`/c/${fact.chat_uid}`}
                                            className="ms-2 text-[13px] text-muted-foreground hover:text-foreground"
                                        >
                                            {t('from a chat')}
                                        </Link>
                                    )}
                                </p>
                                <time className="px-2 text-[13px] whitespace-nowrap text-muted-foreground">
                                    {shortDate(fact.updated_at)}
                                </time>
                                <IconButton label={t('Edit')} onClick={() => setEditing(fact.id)}>
                                    <PencilIcon />
                                </IconButton>
                                <IconButton
                                    label={t('Forget')}
                                    onClick={() => attempt(send('DELETE', `/settings/memory/${fact.id}`))}
                                >
                                    <Trash2Icon />
                                </IconButton>
                            </li>
                        ),
                    )}
                </ul>
                {facts.length === 0 && <p className="text-muted-foreground">{t('Nothing is remembered yet.')}</p>}
            </div>
        </Sectioned>
    );
}
