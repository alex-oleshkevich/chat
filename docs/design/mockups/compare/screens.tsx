import {
    CheckIcon,
    ChevronDownIcon,
    ColumnsIcon,
    CopyIcon,
    EllipsisIcon,
    FolderIcon,
    PaperclipIcon,
    ShareIcon,
    SquareIcon,
    SquareSlashIcon,
    TelescopeIcon,
    XIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';

import { Bar } from '@/components/app-layout';
import { Bubble } from '@/components/chat/bubble';
import { Composer } from '@/components/chat/composer';
import { Markdown } from '@/components/chat/markdown';
import { MessageView, Thinking } from '@/components/chat/message-view';
import { IconButton } from '@/components/icon-button';
import { Segments } from '@/components/segments';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Spinner } from '@/components/ui/spinner';
import type { Message, Model } from '@/types';
import { cn } from 'cn';

import * as data from './data';
import { ASTRA, FABLE, HAIKU, NEON, OPUS, THREE } from './data';

const params = new URLSearchParams(location.search);
const screen = params.get('screen') ?? 'menu';
const phone = innerWidth < 768;
const fresh = ['menu', 'pick', 'set'].includes(screen);
const nothing = () => undefined;
const SHORT = ['Claude', 'GPT', 'Gemini'];

export function Mock() {
    return (
        <>
            <Bar>
                {fresh ? (
                    <Button variant="ghost" size="sm" className="-ms-2">
                        <FolderIcon />
                        Весенняя ярмарка
                        <ChevronDownIcon />
                    </Button>
                ) : (
                    <>
                        <h1 className="flex min-w-0 flex-1 items-center gap-2 text-[15px] tracking-tight">
                            <span className="hidden text-muted-foreground md:block">Весенняя ярмарка</span>
                            <span className="hidden text-input md:block">/</span>
                            <span className="truncate font-semibold">Опт для магазина</span>
                        </h1>
                        <Button variant="outline" size="sm">
                            <ShareIcon />
                            <span className="max-sm:sr-only">Поделиться</span>
                        </Button>
                        <IconButton label="Меню чата">
                            <EllipsisIcon />
                        </IconButton>
                    </>
                )}
            </Bar>
            {fresh ? <Start /> : <Talk />}
        </>
    );
}

/* ---------- Включение режима ---------- */

function Start() {
    return (
        <div className="flex min-h-0 flex-1 flex-col px-2 pb-3 md:px-6">
            <div className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-end md:justify-start md:pt-[42dvh]">
                <Input draft={data.QUESTION} comparing={screen === 'set'} menu={screen === 'menu'} />
            </div>
            {screen === 'pick' && <Picker />}
        </div>
    );
}

function PlusMenu() {
    return (
        <DropdownMenu open modal={false}>
            <DropdownMenuTrigger
                render={<span aria-hidden className="pointer-events-none absolute start-2.5 bottom-2.5 size-9" />}
                nativeButton={false}
            />
            <DropdownMenuContent side="top" className="w-64">
                <DropdownMenuItem>
                    <PaperclipIcon />
                    Добавить файлы
                </DropdownMenuItem>
                <DropdownMenuItem>
                    <SquareSlashIcon />
                    Умения
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem>
                    <TelescopeIcon />
                    Глубокое исследование
                </DropdownMenuItem>
                <DropdownMenuItem className="bg-accent">
                    <ColumnsIcon />
                    Сравнить модели
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function Picker() {
    return (
        <Dialog open>
            <DialogContent
                initialFocus={false}
                className="max-sm:top-auto max-sm:bottom-2 max-sm:max-w-[calc(100%-1rem)] max-sm:translate-y-0 sm:max-w-sm"
            >
                <DialogTitle>Сравнить модели</DialogTitle>
                <div className="-mx-2.5">
                    {[OPUS, ASTRA, NEON, HAIKU, FABLE].map((model) => {
                        const on = THREE.includes(model);

                        return (
                            <button
                                key={model.id}
                                type="button"
                                role="checkbox"
                                aria-checked={on}
                                disabled={!on}
                                className="flex h-10 w-full items-center gap-3 rounded-lg px-2.5 text-start disabled:opacity-50 max-md:h-12"
                            >
                                <span
                                    className={cn(
                                        'grid size-4 shrink-0 place-items-center rounded-[5px] shadow-[inset_0_0_0_1.5px_var(--input)]',
                                        on && 'bg-brand text-brand-foreground shadow-none',
                                    )}
                                >
                                    {on && <CheckIcon className="size-3" strokeWidth={3} />}
                                </span>
                                {model.name}
                            </button>
                        );
                    })}
                </div>
                <div className="flex items-center justify-between gap-3">
                    <span className="text-muted-foreground">2 % тарифа за вопрос</span>
                    <Button>Включить</Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}

/** Включённый режим: нажатие открывает окно с моделями, крестик выключает. */
function ModeButton() {
    return (
        <span className="flex items-center rounded-full bg-brand-soft text-brand">
            <button
                type="button"
                aria-label="Сравнение, 3 модели"
                className="flex h-8 items-center gap-1.5 ps-3 text-sm font-medium pointer-coarse:h-11"
            >
                <ColumnsIcon className="size-4" />3<span className="-ms-0.5 hidden @lg:inline">модели</span>
            </button>
            <button
                type="button"
                aria-label="Выключить сравнение"
                className="grid h-8 w-8 place-items-center pointer-coarse:h-11"
            >
                <XIcon className="size-3.5" />
            </button>
        </span>
    );
}

interface InputProps {
    model?: Model;
    draft?: string;
    answering?: boolean;
    comparing?: boolean;
    menu?: boolean;
}

function Input({ model = OPUS, draft = '', answering = false, comparing = false, menu = false }: InputProps) {
    localStorage.setItem('draft:mock', draft);

    return (
        // Умения уходят в меню «+». В сравнении моделей несколько, поэтому выбора одной нет.
        <div
            className={cn(
                'relative [&_button[aria-label=Умения]]:hidden',
                comparing && '[&_button[aria-label^=Модель]]:hidden',
            )}
        >
            <Composer
                draftKey="mock"
                models={[model]}
                modelId={model.id}
                onModelChange={nothing}
                web
                onWebChange={nothing}
                compare={[]}
                onCompareChange={nothing}
                answerPercent={null}
                onSend={nothing}
                answering={answering}
                onStop={nothing}
            >
                {comparing && <ModeButton />}
            </Composer>
            {menu && <PlusMenu />}
        </div>
    );
}

/* ---------- Чат ---------- */

function Talk() {
    const body: Record<string, ReactNode> = {
        write: phone ? <PhoneAnswers writing /> : <Columns writing />,
        ready: phone ? <PhoneAnswers /> : <Columns />,
        differ: <Differences />,
        merged: <Merged />,
        history: <History />,
    };
    const wide = !phone && ['write', 'ready', 'differ'].includes(screen);
    const view = { ready: 'answers', differ: 'differ', merged: 'merged' }[screen];

    return (
        <>
            <div className="min-h-0 flex-1 overflow-hidden">
                <div
                    className={cn(
                        'mx-auto flex w-full flex-col px-4 pt-2 md:px-6',
                        wide ? 'max-w-[1168px]' : 'max-w-[752px]',
                    )}
                >
                    <div className="mb-5 flex flex-col items-end">
                        <Bubble text={data.QUESTION} />
                    </div>
                    {view && (
                        <div className="mb-4 flex justify-center text-sm">
                            <Segments
                                label="Вид"
                                value={view}
                                options={{ answers: 'Ответы', differ: 'Расхождения', merged: 'Один ответ' }}
                                onChange={nothing}
                            />
                        </div>
                    )}
                    {body[screen]}
                </div>
            </div>
            <div className="mx-auto w-full max-w-[752px] shrink-0 bg-background px-2 pt-2 pb-3 md:px-4">
                <Input
                    model={ASTRA}
                    comparing={screen !== 'history'}
                    answering={screen === 'write'}
                />
            </div>
        </>
    );
}

function Chosen() {
    return <CheckIcon role="img" aria-label="Выбран" className="size-4 text-brand" />;
}

function Choose() {
    return (
        <Button variant="outline" size="sm">
            Выбрать
        </Button>
    );
}

function StopOne() {
    return (
        <IconButton label="Остановить">
            <SquareIcon className="size-3! fill-current" />
        </IconButton>
    );
}

function Copy() {
    return (
        <IconButton label="Скопировать" className="-ms-2 mt-auto text-muted-foreground">
            <CopyIcon />
        </IconButton>
    );
}

function Column({ model, action, children }: { model: Model; action: ReactNode; children: ReactNode }) {
    return (
        <article className="flex min-w-0 flex-col gap-2 px-5 pt-3 pb-3">
            <header className="flex h-8 items-center justify-between gap-2">
                <h3 className="truncate font-semibold">{model.name}</h3>
                {action}
            </header>
            {children}
        </article>
    );
}

function Columns({ writing = false }: { writing?: boolean }) {
    return (
        <div className="grid grid-cols-3 divide-x rounded-2xl shadow-hairline">
            <Column model={OPUS} action={<Chosen />}>
                <Markdown text={data.OPUS_TEXT} growing={false} />
                <Copy />
            </Column>
            <Column model={ASTRA} action={writing ? <StopOne /> : <Choose />}>
                <Markdown text={writing ? data.ASTRA_TEXT.slice(0, 205) : data.ASTRA_TEXT} growing={writing} />
                {!writing && <Copy />}
            </Column>
            <Column model={NEON} action={writing ? <StopOne /> : <Choose />}>
                {writing ? <Thinking /> : <Markdown text={data.NEON_TEXT} growing={false} />}
                {!writing && <Copy />}
            </Column>
        </div>
    );
}

/* ---------- Расхождения ---------- */

interface Row {
    about: string;
    said: [string, string, string];
    /** Чьё мнение отличается. */
    odd?: number;
}

const ROWS: Row[] = [
    { about: 'Рентабельность', said: ['34 %', '34 %', '27 %'], odd: 2 },
    { about: 'Скидка', said: ['20 % от 50 штук', '15 % от 50, 20 % от 100', '20 % от 50 штук'], odd: 1 },
    { about: 'Оплата', said: ['Предоплата 50 %', 'Первый заказ вперёд', 'Отсрочка 14 дней'], odd: 2 },
    { about: 'Бой', said: ['Платит магазин', 'Платит магазин', '—'] },
];

function Differences() {
    return phone ? <DifferCards /> : <DifferTable />;
}

function DifferTable() {
    return (
        <table className="w-full table-fixed text-[15px]">
            <thead>
                <tr className="border-b">
                    <td className="w-[19%]" />
                    {THREE.map(({ name }) => (
                        <th key={name} className="px-3 py-2 text-start font-semibold">
                            {name}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {ROWS.map(({ about, said, odd }) => (
                    <tr key={about} className="border-b last:border-0">
                        <th className="text-start font-normal text-muted-foreground">{about}</th>
                        {said.map((words, index) => (
                            <td key={index} className="py-1.5">
                                <button
                                    type="button"
                                    className={cn('rounded-lg px-3 py-1.5', index === odd && 'bg-mark font-medium')}
                                >
                                    {words}
                                </button>
                            </td>
                        ))}
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

function DifferCards() {
    return (
        <div className="flex flex-col">
            {ROWS.map(({ about, said, odd }) => (
                <section key={about} className="border-b py-2.5 last:border-0">
                    <h3 className="mb-1 font-semibold">{about}</h3>
                    {said.map((words, index) => (
                        <div key={index} className="flex items-baseline gap-3 py-0.5">
                            <span className="w-16 shrink-0 text-muted-foreground">{SHORT[index]}</span>
                            <span className={cn('rounded-md px-1.5', index === odd && 'bg-mark font-medium')}>
                                {words}
                            </span>
                        </div>
                    ))}
                </section>
            ))}
        </div>
    );
}

/* ---------- Сведённый ответ ---------- */

function Merged() {
    return (
        <div className="flex flex-col gap-3">
            <Markdown text={data.MERGED_TEXT} growing={false} />
            <div className="flex items-center justify-between">
                <Copy />
                <Choose />
            </div>
        </div>
    );
}

/* ---------- История ---------- */

const common = {
    chatUid: 'opt',
    thinking: false,
    busy: false,
    onSource: nothing,
    onArtifact: nothing,
    onOpenVersion: nothing,
    onEdit: nothing,
    onRetry: nothing,
};

function History() {
    const said = (text: string): Message => data.message('assistant', text, { model_name: ASTRA.name });

    return (
        <div className="flex flex-col gap-5">
            <div>
                <MessageView {...common} message={said(data.ASTRA_TEXT)} />
                <Button variant="outline" size="sm" className="mt-1">
                    <ColumnsIcon />
                    Ещё 2 ответа
                </Button>
            </div>
            <div className="flex flex-col items-end">
                <Bubble text={data.NEXT_QUESTION} />
            </div>
            <MessageView {...common} message={said(data.NEXT_TEXT)} />
        </div>
    );
}

/* ---------- Телефон ---------- */

function PhoneAnswers({ writing = false }: { writing?: boolean }) {
    const open = writing ? 0 : 1;

    return (
        <>
            <div role="tablist" className="-mx-4 mb-3 flex border-b px-4">
                {SHORT.map((name, index) => (
                    <button
                        key={name}
                        type="button"
                        role="tab"
                        aria-selected={index === open}
                        className={cn(
                            '-mb-px flex h-11 flex-1 items-center justify-center gap-1.5 border-b-2 border-transparent text-muted-foreground',
                            index === open && 'border-brand font-semibold text-foreground',
                        )}
                    >
                        {name}
                        {index === 0 && <Chosen />}
                        {writing && index > 0 && <Spinner className="size-3.5" />}
                    </button>
                ))}
            </div>
            <Markdown text={writing ? data.OPUS_TEXT : data.ASTRA_TEXT} growing={false} />
            <div className="mt-2 flex items-center justify-between">
                <Copy />
                {!writing && <Choose />}
            </div>
        </>
    );
}
