import { Head, useForm } from '@inertiajs/react';
import type { ReactNode } from 'react';

import { AdminHead } from '@/components/admin-layout';
import { Pill } from '@/components/pill';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { money, sign, t } from '@/lib/i18n';
import { cn } from 'cn';

export interface Plan {
    id: number;
    name: string;
    price_cents: number;
    inside_nano: number;
    files_bytes: number;
    loops: number;
    hidden: boolean;
    computer_hours: number;
    paddle_price: string | null;
}

interface Rules {
    trial_nano: number;
    trial_files_bytes: number;
    trial_loops: number;
    free_answers: number;
    own_keys_open: boolean;
    own_files_bytes: number;
    own_loops: number;
    model_fee_permille: number;
    vat_permille: number;
    disk_gb_nano: number;
    computer_hour_nano: number;
    /** What a dollar costs in the currency of the plans, in thousandths. */
    rate_permille: number;
    card_fee_permille: number;
}

interface Markup {
    kind: 'text' | 'image' | 'video' | 'transcription' | 'speech' | 'music' | 'search' | 'computer';
    permille: number;
}

interface PlansProps {
    enabled: boolean;
    configured: boolean;
    markups: Markup[];
    plans: Plan[];
    people: Record<number, number>;
    rules: Rules;
    seller: Seller;
}

interface Terms {
    rate_permille: number;
    fee_permille: number;
    fee_cents: number;
}

/** Who takes the payments in this installation. */
interface Seller {
    name: string;
    currency: string;
    mode: 'off' | 'test' | 'live';
    /** Nothing when they are written on this page. */
    terms: Terms | null;
    /** It keeps prices of its own, and a plan names one of them. */
    lists_prices: boolean;
}

const NANO = 1e9;
const GIGABYTE = 1e9;

const works = (): Record<Markup['kind'], string> => ({
    text: t('Chats and tasks'),
    image: t('Pictures'),
    video: t('Video'),
    transcription: t('Speech to text'),
    speech: t('Reading aloud'),
    music: t('Music'),
    search: t('Internet search'),
    computer: t('Computers'),
});

/** The server counts the same way before it saves a plan. Without a rate nobody knows. */
function left(plan: Plan, share: number, rules: Rules, markup: number, terms: Terms) {
    if (terms.rate_permille === 0) {
        return null;
    }
    const price = (plan.price_cents / 100 / terms.rate_permille) * 1000;
    const fee = (price * terms.fee_permille) / 1000 + terms.fee_cents / 100;
    const received = price / (1 + rules.vat_permille / 1000) - fee;
    const work = (plan.inside_nano / NANO / markup) * (1 + rules.model_fee_permille / 1000);
    const disk = (plan.files_bytes / GIGABYTE) * (rules.disk_gb_nano / NANO);

    return received - (work + disk) * share;
}

export default function Plans({ plans, people, rules, seller, markups, enabled, configured }: PlansProps) {
    const fly = useForm({ enabled, token: '', usage_token: '' });
    const form = useForm({ currency: seller.currency, plans, markups, ...rules });
    const { data, setData } = form;
    const { name, mode, lists_prices } = seller;
    const currency = sign(seller.currency);
    const priced = t('Price, :currency', { currency });
    const terms = seller.terms ?? {
        rate_permille: data.rate_permille,
        fee_permille: data.card_fee_permille,
        fee_cents: 0,
    };
    const chats = (data.markups.find((markup) => markup.kind === 'text')?.permille ?? 1000) / 1000;
    const least = Math.min(...data.markups.map((markup) => markup.permille)) / 1000;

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
                            <Pill tone={mode === 'live' ? 'brand' : 'attn'}>
                                {mode === 'live'
                                    ? t(':name takes payments', { name })
                                    : mode === 'test'
                                      ? t(':name is in test mode', { name })
                                      : t(':name is not connected', { name })}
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
                            <TableHead>{priced}</TableHead>
                            <TableHead>{t('Quota, $')}</TableHead>
                            <TableHead>{t('Files, GB')}</TableHead>
                            <TableHead>{t('Tasks')}</TableHead>
                            <TableHead>{t('Computer hours')}</TableHead>
                            <TableHead className="text-end">{t('We keep if half is spent')}</TableHead>
                            <TableHead className="text-end">{t('At worst')}</TableHead>
                            <TableHead>{t('Hidden')}</TableHead>
                            {lists_prices && <TableHead>{t('Price in :name', { name })}</TableHead>}
                            <TableHead className="pe-0 text-end">{t('People')}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody className="tabular-nums">
                        {data.plans.map((plan) => {
                            const half = left(plan, 0.5, data, chats, terms);
                            const worst = left(plan, 1, data, least, terms);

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
                                            label={priced}
                                            value={plan.price_cents / 100}
                                            onChange={(value) =>
                                                change(plan.id, { price_cents: Math.round(value * 100) })
                                            }
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <Amount
                                            label={t('Quota, $')}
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
                                            label={t('Tasks')}
                                            value={plan.loops}
                                            onChange={(value) => change(plan.id, { loops: Math.round(value) })}
                                        />
                                    </TableCell>
                                    <TableCell>
                                        <Amount
                                            label={t('Computer hours')}
                                            value={plan.computer_hours}
                                            onChange={(value) => change(plan.id, { computer_hours: Math.round(value) })}
                                        />
                                    </TableCell>
                                    <TableCell
                                        className={cn('text-end', half !== null && half < 0 && 'text-destructive')}
                                    >
                                        {half === null ? '–' : money(half * NANO)}
                                    </TableCell>
                                    <TableCell
                                        className={cn('text-end', worst !== null && worst < 0 && 'text-destructive')}
                                    >
                                        {worst === null ? '–' : money(worst * NANO)}
                                    </TableCell>
                                    <TableCell>
                                        <Switch
                                            aria-label={t('Hidden')}
                                            checked={plan.hidden}
                                            disabled={lists_prices && !plan.hidden && Boolean(plan.paddle_price)}
                                            onCheckedChange={(hidden) => change(plan.id, { hidden })}
                                        />
                                    </TableCell>
                                    {lists_prices && (
                                        <TableCell>
                                            <Input
                                                aria-label={t('Price in :name', { name })}
                                                disabled={plan.hidden}
                                                placeholder="pri_…"
                                                value={plan.paddle_price ?? ''}
                                                onChange={(event) =>
                                                    change(plan.id, { paddle_price: event.target.value || null })
                                                }
                                                className="w-36"
                                            />
                                        </TableCell>
                                    )}
                                    <TableCell className="pe-0 text-end">{people[plan.id] ?? 0}</TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
                <p className="mt-4 max-w-3xl text-pretty text-muted-foreground">
                    {t(
                        'At worst the whole quota goes to the work with the smallest markup and the disk is full. A plan that loses money then is not saved unless it is hidden. A new price works for new subscriptions. New volume, files and tasks work for everyone at once.',
                    )}{' '}
                    {lists_prices && t('Change the price in :name first, then here.', { name })}
                </p>
                <div className="mt-10 grid gap-x-16 gap-y-10 lg:grid-cols-2">
                    <Group title={t('Our price, times the cost')}>
                        {Object.entries(works()).map(([kind, name]) => (
                            <Row key={kind} label={name}>
                                <Amount
                                    label={name}
                                    min={1}
                                    value={
                                        (data.markups.find((markup) => markup.kind === kind)?.permille ?? 1000) / 1000
                                    }
                                    onChange={(value) =>
                                        setData(
                                            'markups',
                                            data.markups.map((markup) =>
                                                markup.kind === kind
                                                    ? { ...markup, permille: Math.round(value * 1000) }
                                                    : markup,
                                            ),
                                        )
                                    }
                                />
                            </Row>
                        ))}
                        <p className="pt-4 text-pretty text-muted-foreground">
                            {t(
                                'The quota of a plan is spent at these prices. A new number works for new requests at once, and what is already spent does not change.',
                            )}
                        </p>
                    </Group>
                    <Group title={t('Trial of a new person')}>
                        <Row label={t('Quota, $, once')}>
                            <Amount
                                label={t('Quota, $, once')}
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
                        <Row label={t('Tasks')}>
                            <Amount
                                label={t('Tasks')}
                                value={data.trial_loops}
                                onChange={(value) => setData('trial_loops', Math.round(value))}
                            />
                        </Row>
                        <Row label={t('Free answers a day, when a plan is used up')}>
                            <Amount
                                label={t('Free answers a day, when a plan is used up')}
                                value={data.free_answers}
                                onChange={(value) => setData('free_answers', Math.round(value))}
                            />
                        </Row>
                    </Group>
                    <Group title={t('Our costs')}>
                        {!seller.terms && (
                            <>
                                <Row label={t('A dollar costs, :currency', { currency })}>
                                    <Amount
                                        label={t('A dollar costs, :currency', { currency })}
                                        min={0.001}
                                        value={data.rate_permille / 1000}
                                        onChange={(value) => setData('rate_permille', Math.round(value * 1000))}
                                    />
                                </Row>
                                <Row label={t('Fee of the payment service, %')}>
                                    <Amount
                                        label={t('Fee of the payment service, %')}
                                        value={data.card_fee_permille / 10}
                                        onChange={(value) => setData('card_fee_permille', Math.round(value * 10))}
                                    />
                                </Row>
                            </>
                        )}
                        <Row label={t('Fee of the model provider, %')}>
                            <Amount
                                label={t('Fee of the model provider, %')}
                                value={data.model_fee_permille / 10}
                                onChange={(value) => setData('model_fee_permille', Math.round(value * 10))}
                            />
                        </Row>
                        <Row label={t('VAT inside the price, %')}>
                            <Amount
                                label={t('VAT inside the price, %')}
                                value={data.vat_permille / 10}
                                onChange={(value) => setData('vat_permille', Math.round(value * 10))}
                            />
                        </Row>
                        <Row label={t('A gigabyte of disk a month, $')}>
                            <Amount
                                label={t('A gigabyte of disk a month, $')}
                                value={data.disk_gb_nano / NANO}
                                onChange={(value) => setData('disk_gb_nano', Math.round(value * NANO))}
                            />
                        </Row>
                        <Row label={t('An hour of a computer, $')}>
                            <Amount
                                label={t('An hour of a computer, $')}
                                value={data.computer_hour_nano / NANO}
                                onChange={(value) => setData('computer_hour_nano', Math.round(value * NANO))}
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
                        {data.own_keys_open && (
                            <>
                                <Row label={t('Files, GB')}>
                                    <Amount
                                        label={t('Files, GB')}
                                        value={data.own_files_bytes / GIGABYTE}
                                        onChange={(value) => setData('own_files_bytes', Math.round(value * GIGABYTE))}
                                    />
                                </Row>
                                <Row label={t('Tasks')}>
                                    <Amount
                                        label={t('Tasks')}
                                        value={data.own_loops}
                                        onChange={(value) => setData('own_loops', Math.round(value))}
                                    />
                                </Row>
                            </>
                        )}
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

interface AmountProps {
    label: string;
    min?: number;
    value: number;
    onChange: (value: number) => void;
}

function Amount({ label, min = 0, value, onChange }: AmountProps) {
    return (
        <Input
            type="number"
            min={min}
            step="any"
            required
            aria-label={label}
            value={Number.isNaN(value) ? '' : value}
            onChange={(event) => onChange(event.target.valueAsNumber)}
            className="w-24 text-end tabular-nums"
        />
    );
}
