import { Head, useForm } from '@inertiajs/react';
import type { ReactNode } from 'react';

import { AdminHead } from '@/components/admin-layout';
import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { t } from '@/lib/i18n';

export interface Plan {
    id: number;
    name: string;
    price_cents: number;
    inside_nano: number;
    files_bytes: number;
    loops: number;
    hidden: boolean;
    computer_hours: number;
    model_ids: string;
    paddle_price: string | null;
}

interface Rules {
    trial_nano: number;
    trial_files_bytes: number;
    trial_loops: number;
    own_keys_open: boolean;
    own_files_bytes: number;
    own_loops: number;
    model_fee_permille: number;
}

interface PlansProps {
    enabled: boolean;
    configured: boolean;
    models: { id: number; name: string }[];
    plans: Plan[];
    people: Record<number, number>;
    rules: Rules;
    paddle: 'off' | 'sandbox' | 'live';
}

const NANO = 1e9;
const GIGABYTE = 1e9;

/** Paddle takes 5 % and 50 cents of every payment. */
function left(plan: Plan, share: number, fee: number) {
    const price = plan.price_cents / 100;
    const kept = price * 0.95 - 0.5 - (plan.inside_nano / NANO) * share * (1 + fee / 1000);

    return `${Math.round((kept / price) * 100)} %`;
}

export default function Plans({ plans, people, rules, paddle, models, enabled, configured }: PlansProps) {
    const fly = useForm({ enabled, token: '', usage_token: '' });
    const form = useForm({ plans, ...rules });
    const { data, setData } = form;

    function change(id: number, patch: Partial<Plan>) {
        setData(
            'plans',
            data.plans.map((plan) => (plan.id === id ? { ...plan, ...patch } : plan)),
        );
    }

    return (
        <>
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    form.put('/admin/plans', { preserveScroll: true, preserveState: 'errors' });
                }}
            >
                <Head title={t('Plans')} />
                <AdminHead
                    title={
                        <span className="flex items-center gap-2.5">
                            {t('Plans')}
                            <Pill tone={paddle === 'live' ? 'brand' : 'attn'}>
                                {paddle === 'live'
                                    ? t('Paddle takes payments')
                                    : paddle === 'sandbox'
                                      ? t('Paddle is in test mode')
                                      : t('Paddle is not connected')}
                            </Pill>
                        </span>
                    }
                >
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={data.plans.some((p) => !p.id)}
                        onClick={() =>
                            setData('plans', [
                                ...data.plans,
                                {
                                    id: 0,
                                    name: '',
                                    price_cents: 100,
                                    inside_nano: 0,
                                    files_bytes: 0,
                                    loops: 0,
                                    paddle_price: null,
                                    hidden: true,
                                    computer_hours: 0,
                                    model_ids: '[]',
                                },
                            ])
                        }
                    >
                        {t('New plan')}
                    </Button>
                    {form.isDirty && (
                        <Button type="button" variant="outline" size="sm" onClick={() => form.reset()}>
                            {t('Cancel')}
                        </Button>
                    )}
                    <Button type="submit" size="sm" disabled={!form.isDirty || form.processing}>
                        {t('Save')}
                    </Button>
                </AdminHead>
                {Object.values(form.errors).length > 0 && (
                    <p role="alert" className="mb-4 text-destructive">
                        {Object.values(form.errors).join(' ')}
                    </p>
                )}
                <Table>
                    <TableHeader>
                        <TableRow>
                            <TableHead className="sticky start-0 z-10 bg-background ps-px">{t('Plan')}</TableHead>
                            <TableHead>{t('Price, $')}</TableHead>
                            <TableHead>{t('Models inside, $')}</TableHead>
                            <TableHead>{t('Files, GB')}</TableHead>
                            <TableHead>{t('Recurring tasks')}</TableHead>
                            <TableHead>{t('Hidden')}</TableHead>
                            <TableHead>{t('Computer hours')}</TableHead>
                            <TableHead>{t('Models')}</TableHead>
                            <TableHead>{t('Price in Paddle')}</TableHead>
                            <TableHead className="text-end">{t('People')}</TableHead>
                            <TableHead className="text-end">{t('We keep if half is spent')}</TableHead>
                            <TableHead className="pe-0 text-end">{t('If all is spent')}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody className="tabular-nums">
                        {data.plans.map((plan) => {
                            const ids: number[] = JSON.parse(plan.model_ids);
                            return (
                                <TableRow key={plan.id}>
                                    <TableCell className="sticky start-0 z-10 bg-background ps-px">
                                        <Input
                                            aria-label={t('Name')}
                                            required
                                            maxLength={40}
                                            value={plan.name}
                                            onChange={(event) => change(plan.id, { name: event.target.value })}
                                            className="w-24 font-medium"
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <Amount
                                            label={t('Price, $')}
                                            value={plan.price_cents / 100}
                                            onChange={(value) =>
                                                change(plan.id, { price_cents: Math.round(value * 100) })
                                            }
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <Amount
                                            label={t('Models inside, $')}
                                            value={plan.inside_nano / NANO}
                                            onChange={(value) =>
                                                change(plan.id, { inside_nano: Math.round(value * NANO) })
                                            }
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <Amount
                                            label={t('Files, GB')}
                                            value={plan.files_bytes / GIGABYTE}
                                            onChange={(value) =>
                                                change(plan.id, { files_bytes: Math.round(value * GIGABYTE) })
                                            }
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <Amount
                                            label={t('Recurring tasks')}
                                            value={plan.loops}
                                            onChange={(value) => change(plan.id, { loops: Math.round(value) })}
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <Switch
                                            aria-label={t('Hidden')}
                                            checked={plan.hidden}
                                            disabled={Boolean(plan.paddle_price)}
                                            onCheckedChange={(hidden) => change(plan.id, { hidden })}
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <Amount
                                            label={t('Computer hours')}
                                            value={plan.computer_hours}
                                            onChange={(value) => change(plan.id, { computer_hours: Math.round(value) })}
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <details>
                                            <summary className="cursor-pointer">
                                                {ids.length || t('All models')}
                                            </summary>
                                            {[
                                                ...models,
                                                ...ids
                                                    .filter((id) => !models.some((m) => m.id === id))
                                                    .map((id) => ({ id, name: `#${id} (${t('Deleted')})` })),
                                            ].map((m) => {
                                                return (
                                                    <label className="flex items-center gap-2 py-1" key={m.id}>
                                                        <input
                                                            type="checkbox"
                                                            checked={ids.includes(m.id)}
                                                            onChange={(ev) =>
                                                                change(plan.id, {
                                                                    model_ids: JSON.stringify(
                                                                        ev.target.checked
                                                                            ? [...ids, m.id]
                                                                            : ids.filter((id) => id !== m.id),
                                                                    ),
                                                                })
                                                            }
                                                        />
                                                        {m.name}
                                                    </label>
                                                );
                                            })}
                                            <button type="button" onClick={() => change(plan.id, { model_ids: '[]' })}>
                                                {t('All models')}
                                            </button>
                                        </details>
                                    </TableCell>
                                    <TableCell>
                                        <Input
                                            aria-label={t('Price in Paddle')}
                                            disabled={plan.hidden}
                                            placeholder="pri_…"
                                            value={plan.paddle_price ?? ''}
                                            onChange={(event) =>
                                                change(plan.id, { paddle_price: event.target.value || null })
                                            }
                                            className="w-36"
                                        />
                                    </TableCell>
                                    <TableCell className="text-end">{people[plan.id] ?? 0}</TableCell>
                                    <TableCell className="text-end">
                                        {left(plan, 0.5, data.model_fee_permille)}
                                    </TableCell>
                                    <TableCell className="pe-0 text-end">
                                        {left(plan, 1, data.model_fee_permille)}
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
                <p className="mt-4 max-w-3xl text-pretty text-muted-foreground">
                    {t(
                        'What we keep is counted after the fees of Paddle (5 % and $0.50) and of the model provider. Change the price in Paddle first, then here: a new price works for new subscriptions. New volume, files and recurring tasks work for everyone at once.',
                    )}
                </p>
                <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-2">
                    <Group title={t('Trial of a new person')}>
                        <Row label={t('Models, $, once')}>
                            <Amount
                                label={t('Models, $, once')}
                                value={data.trial_nano / NANO}
                                onChange={(value) => setData('trial_nano', Math.round(value * NANO))}
                            />
                        </Row>
                        <Row label={t('Files, GB')}>
                            <Amount
                                label={t('Files, GB')}
                                value={data.trial_files_bytes / GIGABYTE}
                                onChange={(value) => setData('trial_files_bytes', Math.round(value * GIGABYTE))}
                            />
                        </Row>
                        <Row label={t('Recurring tasks')}>
                            <Amount
                                label={t('Recurring tasks')}
                                value={data.trial_loops}
                                onChange={(value) => setData('trial_loops', Math.round(value))}
                            />
                        </Row>
                        <Row label={t('Fee of the model provider, %')}>
                            <Amount
                                label={t('Fee of the model provider, %')}
                                value={data.model_fee_permille / 10}
                                onChange={(value) => setData('model_fee_permille', Math.round(value * 10))}
                            />
                        </Row>
                    </Group>
                    <Group title={t('Own keys')}>
                        <Row label={t('People may use their own keys')}>
                            <Switch
                                aria-label={t('People may use their own keys')}
                                checked={data.own_keys_open}
                                onCheckedChange={(open) => setData('own_keys_open', open)}
                            />
                        </Row>
                        <Row label={t('Files, GB')}>
                            <Amount
                                label={t('Files, GB')}
                                value={data.own_files_bytes / GIGABYTE}
                                onChange={(value) => setData('own_files_bytes', Math.round(value * GIGABYTE))}
                            />
                        </Row>
                        <Row label={t('Recurring tasks')}>
                            <Amount
                                label={t('Recurring tasks')}
                                value={data.own_loops}
                                onChange={(value) => setData('own_loops', Math.round(value))}
                            />
                        </Row>
                    </Group>
                </div>
            </form>
            <form
                className="mt-10 max-w-xl space-y-4 border-t pt-6"
                onSubmit={(event) => {
                    event.preventDefault();
                    fly.put('/admin/computers', {
                        preserveScroll: true,
                        onSuccess: () => fly.reset('token', 'usage_token'),
                    });
                }}
            >
                <Group title={t('My computer') + ' · Fly Sprites'}>
                    <Row label={t('Enable computers')}>
                        <Switch
                            aria-label={t('Enable computers')}
                            checked={fly.data.enabled}
                            onCheckedChange={(v) => fly.setData('enabled', v)}
                        />
                    </Row>
                </Group>
                <p className="text-sm text-muted-foreground">{t('Set monthly hours above. Zero disables access.')}</p>
                <Input
                    type="password"
                    autoComplete="new-password"
                    aria-label="Fly API token"
                    placeholder={configured ? t('Replace saved token') : 'Fly API token'}
                    value={fly.data.token}
                    onChange={(event) => fly.setData('token', event.target.value)}
                />
                <Input
                    type="password"
                    autoComplete="new-password"
                    aria-label="Fly usage token"
                    placeholder="Fly usage token (optional)"
                    value={fly.data.usage_token}
                    onChange={(event) => fly.setData('usage_token', event.target.value)}
                />
                <Button type="submit" disabled={fly.processing}>
                    {t('Check and save')}
                </Button>
                {fly.recentlySuccessful && (
                    <span role="status" className="ms-3">
                        {t('Saved')}
                    </span>
                )}
                {Object.values(fly.errors).map((error) => (
                    <p role="alert" key={error}>
                        {error}
                    </p>
                ))}
            </form>
        </>
    );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section>
            <h2 className="mb-2 text-base font-semibold tracking-tight">{title}</h2>
            <div className="divide-y">{children}</div>
        </section>
    );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
    return (
        <div className="flex min-h-14 items-center justify-between gap-4">
            <span>{label}</span>
            {children}
        </div>
    );
}

function Amount({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
    return (
        <Input
            type="number"
            min={0}
            step="any"
            required
            aria-label={label}
            value={Number.isNaN(value) ? '' : value}
            onChange={(event) => onChange(event.target.valueAsNumber)}
            className="w-24 text-end tabular-nums"
        />
    );
}
