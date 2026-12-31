import { ChevronLeftIcon, ChevronRightIcon, ChevronUpIcon, PlusIcon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { IconButton } from '@/components/icon-button';
import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Spinner } from '@/components/ui/spinner';
import { Textarea } from '@/components/ui/textarea';
import { reason, send } from '@/lib/http';
import { locale, t, tn } from '@/lib/i18n';
import type { FileCard, Outline, ResearchLevel, ResearchSize, Wish } from '@/types';

interface Offer {
    sizes: {
        size: ResearchSize;
        /** Ceilings in thousandths of the plan, from less to more. */
        shares: number[];
        minutes: number[];
        parts: number;
        refusal: string | null;
    }[];
    size: ResearchSize;
    model_id: number;
    models: { id: number; name: string }[];
    busy: string | null;
}

export interface Asked {
    text: string;
    files: FileCard[];
    chatUid?: string;
    temporary?: boolean;
    /** Writes the report. */
    modelId: number | null;
}

interface ResearchStartProps {
    asked: Asked;
    onStart: (wish: Wish) => unknown;
    onClose: () => void;
}

const LEVELS: ResearchLevel[] = ['less', 'usual', 'more'];
const NO_PLAN: Outline = { parts: [], assumptions: [] };
const BUSY_MS = 5000;

interface Left {
    question: string;
    picked?: ResearchSize;
    money: ResearchLevel;
    time: ResearchLevel;
    researcher?: number;
    plan?: Outline;
}

/** A window closed by accident opens with the same choice, and its outline is not asked from the model again. */
let left: Left | undefined;

function percent(share: number) {
    const digits = share < 30 ? 1 : 0;
    const shown = digits ? share / 10 : Math.ceil(share / 10);

    return shown.toLocaleString(locale(), { maximumFractionDigits: digits });
}

export function ResearchStart({ asked, onStart, onClose }: ResearchStartProps) {
    const [offer, setOffer] = useState<Offer>();
    const [problem, setProblem] = useState<string>();
    const { chatUid, modelId, text, temporary } = asked;
    const files = asked.files.map((file) => file.uid).join();
    const question = JSON.stringify([chatUid, text, files, temporary]);
    const [before] = useState(left?.question === question ? left : undefined);
    const [picked, setPicked] = useState(before?.picked);
    const [money, setMoney] = useState<ResearchLevel>(before?.money ?? 'usual');
    const [time, setTime] = useState<ResearchLevel>(before?.time ?? 'usual');
    const [researcher, setResearcher] = useState(before?.researcher);
    const [plan, setPlan] = useState(before?.plan);
    const [planning, setPlanning] = useState(false);
    const [asks, setAsks] = useState(0);
    const start = useRef<HTMLButtonElement>(null);
    const busy = Boolean(offer?.busy);
    const planned = before?.plan !== undefined;

    useEffect(() => {
        const abort = new AbortController();
        const query = new URLSearchParams({ letters: String(text.length), files });
        if (chatUid) {
            query.set('chat', chatUid);
        }
        if (modelId) {
            query.set('model_id', String(modelId));
        }
        if (researcher) {
            query.set('researcher_id', String(researcher));
        }
        send<Offer>('GET', `/research/offer?${query}`, undefined, abort.signal)
            .then((fresh) => {
                setOffer(fresh);
                setProblem(undefined);
            })
            .catch((error: unknown) => !abort.signal.aborted && setProblem(reason(error)));

        return () => abort.abort();
    }, [chatUid, modelId, researcher, text, files, asks]);

    // Nobody tells this window that the other research is over.
    useEffect(() => {
        if (!busy) {
            return;
        }
        const timer = setInterval(() => setAsks((count) => count + 1), BUSY_MS);

        return () => clearInterval(timer);
    }, [busy]);

    useEffect(() => {
        if (planned) {
            return;
        }
        const abort = new AbortController();
        const question = { chat: chatUid, content: text || t('Look into the attached files'), temporary };
        send<Outline>('POST', '/research/plan', question, abort.signal)
            .then((made) => setPlan((mine) => mine ?? made))
            // Without a plan the researcher splits the question itself.
            .catch(() => !abort.signal.aborted && setPlan((mine) => mine ?? NO_PLAN));

        return () => abort.abort();
    }, [chatUid, text, temporary, planned]);

    const size = picked ?? offer?.size ?? 'short';
    const terms = offer?.sizes.find((candidate) => candidate.size === size);
    const refusal = problem ?? offer?.busy ?? terms?.refusal;

    function begin() {
        if (!terms || refusal) {
            return;
        }
        const parts = (plan?.parts ?? []).filter((part) => part.trim()).slice(0, terms.parts);
        const assumptions = (plan?.assumptions ?? []).filter((line) => line.trim());
        left = undefined;
        onStart({
            size,
            money,
            time,
            model_id: offer?.model_id,
            share: terms.shares[LEVELS.indexOf(money)],
            plan: parts.length + assumptions.length > 0 ? { parts, assumptions } : undefined,
        });
    }

    function close() {
        left = { question, picked, money, time, researcher, plan: plan === NO_PLAN ? undefined : plan };
        onClose();
    }

    return (
        <Dialog open onOpenChange={(open) => !open && close()}>
            <DialogContent
                initialFocus={start}
                className="gap-5 max-sm:top-auto max-sm:bottom-0 max-sm:max-w-full max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))]"
            >
                {planning && plan ? (
                    <>
                        <header className="flex items-center gap-1">
                            <IconButton label={t('Back')} className="-ms-2" onClick={() => setPlanning(false)}>
                                <ChevronLeftIcon />
                            </IconButton>
                            <DialogTitle>{t('Outline')}</DialogTitle>
                        </header>
                        <PlanEditor plan={plan} most={terms?.parts ?? 3} onChange={setPlan} />
                    </>
                ) : (
                    <>
                        <DialogTitle>{t('Deep research')}</DialogTitle>
                        <Segments
                            wide
                            label={t('Size')}
                            value={size}
                            options={{ short: t('Short'), usual: t('Usual'), detailed: t('Detailed') }}
                            faint={offer?.sizes.filter((one) => one.refusal).map((one) => one.size)}
                            onChange={setPicked}
                        />
                        <div className="-my-2 flex flex-col text-[15px]">
                            <button
                                type="button"
                                disabled={!plan}
                                className="flex h-12 items-center justify-between rounded-lg outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                                onClick={() => setPlanning(true)}
                            >
                                {t('Outline')}
                                {plan ? (
                                    <ChevronRightIcon className="size-4 text-muted-foreground" />
                                ) : (
                                    <Spinner className="size-4 text-muted-foreground" />
                                )}
                            </button>
                            {offer && terms ? (
                                <>
                                    <Pick
                                        name={t('Researcher')}
                                        value={String(offer.model_id)}
                                        options={offer.models.map(({ id, name }) => [String(id), name])}
                                        onChange={(id) => setResearcher(Number(id))}
                                    />
                                    <Pick
                                        name={t('Cost')}
                                        {...choice(terms.shares, money)}
                                        text={(share) => t('up to :percent% of the plan', { percent: percent(share) })}
                                        onChange={setMoney}
                                    />
                                    <Pick
                                        name={t('Time')}
                                        {...choice(terms.minutes, time)}
                                        text={(count) => tn(count, 'up to :count minute', 'up to :count minutes')}
                                        onChange={setTime}
                                    />
                                </>
                            ) : (
                                !problem && [1, 2, 3].map((row) => <Skeleton key={row} className="my-3 h-6" />)
                            )}
                        </div>
                        {refusal && (
                            <p role="alert" className="text-muted-foreground">
                                {refusal}
                            </p>
                        )}
                        <Button ref={start} size="lg" disabled={!terms || Boolean(refusal)} onClick={begin}>
                            {t('Begin')}
                        </Button>
                    </>
                )}
            </DialogContent>
        </Dialog>
    );
}

/** Little money left makes the upper steps the same, and one of them is enough. */
function choice(steps: number[], value: ResearchLevel) {
    const open = LEVELS.filter((_, index) => index === 0 || steps[index] > steps[index - 1]);
    const known = open.findLast((level) => LEVELS.indexOf(level) <= LEVELS.indexOf(value)) ?? 'less';

    return {
        value: known,
        options: open.map((level) => [level, steps[LEVELS.indexOf(level)]] as [ResearchLevel, number]),
    };
}

interface PickProps<K extends string, V extends string | number> {
    name: string;
    value: K;
    options: [K, V][];
    text?: (value: V) => string;
    onChange: (value: K) => void;
}

function Pick<K extends string, V extends string | number>({ name, value, options, text, onChange }: PickProps<K, V>) {
    const items = Object.fromEntries(options.map(([key, shown]) => [key, text ? text(shown) : String(shown)]));

    return (
        <Select items={items} value={value} onValueChange={(next) => next && onChange(next as K)}>
            <SelectTrigger
                aria-label={name}
                className="h-12! w-full rounded-lg border-0 bg-transparent px-0 text-[15px] shadow-none"
            >
                {name}
                <SelectValue className="min-w-0 justify-end truncate ps-4 text-end" />
            </SelectTrigger>
            <SelectContent
                align="end"
                alignItemWithTrigger={false}
                className="max-h-[min(20rem,var(--available-height))] w-auto max-w-[calc(100vw-24px)]"
            >
                <SelectGroup>
                    {options.map(([key]) => (
                        <SelectItem key={key} value={key}>
                            {items[key]}
                        </SelectItem>
                    ))}
                </SelectGroup>
            </SelectContent>
        </Select>
    );
}

interface PlanEditorProps {
    plan: Outline;
    most: number;
    onChange: (plan: Outline) => void;
}

function PlanEditor({ plan, most, onChange }: PlanEditorProps) {
    const parts = plan.parts.slice(0, most);
    // What a smaller size does not take stays for the case of a larger one.
    const rest = plan.parts.slice(most);

    return (
        <div className="-mx-1 -mt-1 flex max-h-[60dvh] flex-col gap-5 overflow-y-auto p-1">
            <Lines
                label={t('Part')}
                add={t('Add a part')}
                lines={parts}
                most={most}
                sorted
                onChange={(lines) => onChange({ ...plan, parts: [...lines, ...rest] })}
            />
            <section className="flex flex-col gap-2">
                <h3 className="font-medium">{t('Assumptions')}</h3>
                <Lines
                    label={t('Assumptions')}
                    add={t('Add')}
                    lines={plan.assumptions}
                    most={3}
                    onChange={(assumptions) => onChange({ ...plan, assumptions })}
                />
            </section>
        </div>
    );
}

interface LinesProps {
    label: string;
    add: string;
    lines: string[];
    most: number;
    sorted?: boolean;
    onChange: (lines: string[]) => void;
}

function Lines({ label, add, lines, most, sorted = false, onChange }: LinesProps) {
    const raise = (index: number) => onChange(lines.toSpliced(index - 1, 2, lines[index], lines[index - 1]));

    return (
        <ul className="flex flex-col gap-2">
            {lines.map((line, index) => (
                <li key={index} className="flex items-center gap-1">
                    <Textarea
                        aria-label={sorted ? `${label} ${index + 1}` : label}
                        dir="auto"
                        rows={1}
                        maxLength={200}
                        className="min-h-10 resize-none"
                        autoFocus={line === ''}
                        value={line}
                        onChange={(event) => onChange(lines.with(index, event.target.value.replaceAll('\n', ' ')))}
                        onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
                    />
                    {sorted && (
                        <IconButton label={t('Move up')} disabled={index === 0} onClick={() => raise(index)}>
                            <ChevronUpIcon />
                        </IconButton>
                    )}
                    <IconButton label={t('Remove')} onClick={() => onChange(lines.toSpliced(index, 1))}>
                        <XIcon />
                    </IconButton>
                </li>
            ))}
            {lines.length < most && (
                <li>
                    <Button variant="ghost" size="sm" className="-ms-2" onClick={() => onChange([...lines, ''])}>
                        <PlusIcon />
                        {add}
                    </Button>
                </li>
            )}
        </ul>
    );
}
