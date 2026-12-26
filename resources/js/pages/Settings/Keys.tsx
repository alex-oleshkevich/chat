import { Form, Head, router } from '@inertiajs/react';
import { useState } from 'react';

import { FormField } from '@/components/form-field';
import { LimitDialog } from '@/components/limit-dialog';
import { Sectioned } from '@/components/section-nav';
import { mySections } from '@/components/sections';
import { Button } from '@/components/ui/button';
import { money, t } from '@/lib/i18n';
import type { ProviderKind } from '@/types';

type Maker = Exclude<ProviderKind, 'compatible'>;

interface OwnKey {
    kind: Maker;
    key_hint: string;
    problem: string | null;
}

const makers: { kind: Maker; name: string; site: string }[] = [
    { kind: 'openrouter', name: 'OpenRouter', site: 'openrouter.ai/settings/keys' },
    { kind: 'openai', name: 'OpenAI', site: 'platform.openai.com/api-keys' },
    { kind: 'anthropic', name: 'Anthropic', site: 'platform.claude.com' },
    { kind: 'deepseek', name: 'DeepSeek', site: 'platform.deepseek.com/api_keys' },
    { kind: 'xai', name: 'xAI', site: 'console.x.ai' },
];

interface KeysProps {
    keys: OwnKey[];
    open: boolean;
    stop_nano: number | null;
    spent_nano: number;
}

export default function Keys({ keys, open, stop_nano, spent_nano }: KeysProps) {
    const [adding, setAdding] = useState<Maker>();
    const [stopping, setStopping] = useState(false);

    return (
        <>
            <Head title={t('My own keys')} />
            <Sectioned title={t('Settings')} sections={mySections()}>
                <div className="flex max-w-2xl flex-col gap-8">
                    <header>
                        <h2 className="text-2xl font-semibold tracking-tight">{t('My own keys')}</h2>
                        <p className="mt-1.5 text-pretty text-muted-foreground">
                            {t(
                                'With your own key the service is free, and you pay the owner of the model at their prices. The key is stored encrypted, and we cannot show it again, not even to you.',
                            )}
                        </p>
                        {!open && <p className="mt-3">{t('Own keys are switched off for now.')}</p>}
                    </header>
                    <ul className="divide-y">
                        {makers.map(({ kind, name, site }) => {
                            const key = keys.find((candidate) => candidate.kind === kind);

                            return (
                                <li key={kind} className="py-4">
                                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                                        <span
                                            aria-hidden
                                            className="grid size-9.5 place-items-center rounded-[10px] bg-muted font-semibold"
                                        >
                                            {name[0]}
                                        </span>
                                        <div className="min-w-0 flex-1">
                                            <p className="font-medium">{name}</p>
                                            <p
                                                className={
                                                    key?.problem
                                                        ? 'text-[13px] text-destructive'
                                                        : 'text-[13px] text-muted-foreground'
                                                }
                                            >
                                                {key
                                                    ? key.problem
                                                        ? t('The key …:hint is not accepted any more', {
                                                              hint: key.key_hint,
                                                          })
                                                        : t('The key …:hint works', { hint: key.key_hint })
                                                    : t('Keys are made on :site', { site })}
                                            </p>
                                        </div>
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            disabled={!open}
                                            onClick={() => setAdding(adding === kind ? undefined : kind)}
                                        >
                                            {key ? t('Replace') : t('Add')}
                                        </Button>
                                        {key && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                onClick={() =>
                                                    router.delete(`/settings/keys/${kind}`, { preserveScroll: true })
                                                }
                                            >
                                                {t('Delete')}
                                            </Button>
                                        )}
                                    </div>
                                    {adding === kind && (
                                        <Form
                                            method="put"
                                            action={`/settings/keys/${kind}`}
                                            options={{ preserveScroll: true }}
                                            onSuccess={() => setAdding(undefined)}
                                            className="mt-4 flex items-end gap-2 sm:ps-13.5"
                                        >
                                            {({ errors, processing }) => (
                                                <>
                                                    <div className="flex-1">
                                                        <FormField
                                                            name="key"
                                                            label={t('Key of :name', { name })}
                                                            type="password"
                                                            autoComplete="off"
                                                            autoFocus
                                                            required
                                                            error={errors.key ?? errors.base_url}
                                                        />
                                                    </div>
                                                    <Button type="submit" size="lg" disabled={processing}>
                                                        {t('Check and save')}
                                                    </Button>
                                                </>
                                            )}
                                        </Form>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                    {keys.length > 0 && (
                        <section className="flex flex-wrap items-center justify-between gap-4 border-t pt-6">
                            <div>
                                <h3 className="font-medium">{t('Stop when a month costs more than')}</h3>
                                <p className="text-[13px] text-muted-foreground">
                                    {t('So a forgotten loop does not spend too much. This month: :sum.', {
                                        sum: money(spent_nano),
                                    })}
                                </p>
                            </div>
                            <Button variant="outline" onClick={() => setStopping(true)}>
                                {stop_nano === null ? t('no limit') : money(stop_nano)}
                            </Button>
                        </section>
                    )}
                </div>
            </Sectioned>
            {stopping && (
                <LimitDialog
                    title={t('Stop when a month costs more than')}
                    limitNano={stop_nano}
                    onSave={(nano) => router.put('/settings/keys', { stop_nano: nano }, { preserveScroll: true })}
                    onClose={() => setStopping(false)}
                />
            )}
        </>
    );
}
