import {
    ArrowUpIcon,
    AtSignIcon,
    AudioLinesIcon,
    GlobeIcon,
    MousePointerClickIcon,
    PaperclipIcon,
    PlusIcon,
    SquareIcon,
    SquareSlashIcon,
    XIcon,
} from 'lucide-react';
import { usePage } from '@inertiajs/react';
import {
    memo,
    useEffect,
    useEffectEvent,
    useImperativeHandle,
    useRef,
    useState,
    type ClipboardEvent,
    type KeyboardEvent,
    type ReactNode,
    type Ref,
} from 'react';

import {
    AttachmentTray,
    BlindWarning,
    needsEyes,
    DropArea,
    FilePicker,
    useAttachments,
    type PickerHandle,
} from '@/components/chat/attachments';
import { CompareButton, CompareDialog } from '@/components/chat/compare';
import { ConnectionItems, ConnectionsButton } from '@/components/chat/connections-button';
import { DepthButton, DepthSection, useDepths } from '@/components/chat/depth';
import { ModelPicker } from '@/components/chat/model-picker';
import { ResearchStart, type Asked } from '@/components/chat/research-start';
import {
    missing,
    SkillForm,
    SkillList,
    toWords,
    type Filled,
    type SkillListHandle,
} from '@/components/chat/skill-picker';
import { DictateButton } from '@/components/chat/voice';
import { IconButton } from '@/components/icon-button';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { t } from '@/lib/i18n';
import { claimDrafts, moveDraft, OpenDraft, readDraft } from '@/lib/drafts';
import { questionId } from '@/lib/use-chat';
import type { Waiting } from '@/lib/line';
import { useFree } from '@/lib/plan';
import { usePreference } from '@/lib/storage';
import type { Depth, FileCard, Model, Outgoing, Pointed, Skill, Wish } from '@/types';
import { cn } from 'cn';

export interface ComposerHandle {
    focus: () => void;
    put: (question: Outgoing) => void;
    /** Without files the person chooses them. */
    attach: (files?: Iterable<File>) => void;
    /** Opens the form of a skill over the field. */
    use: (skill: Skill) => void;
}

interface ComposerProps {
    draftKey: string;
    /** Nothing when the question begins a new chat. */
    chatUid?: string;
    temporary?: boolean;
    models: Model[];
    modelId: number | null;
    onModelChange: (id: number) => void;
    web: boolean;
    onWebChange: (web: boolean) => void;
    connections?: string[] | null;
    onConnectionsChange?: (chosen: string[]) => void;
    room?: boolean;
    onTyping?: () => void;
    files?: FileCard[];
    skill?: Skill | null;
    /** How the last question of the chat was asked. */
    depth?: Depth;
    /** The models that answer together. Empty when one answers. */
    compare: number[];
    onCompareChange: (ids: number[]) => void;
    answerPercent: number | null;
    /** What the person has open and selected beside the chat. */
    pointed?: Pointed;
    onLetGo?: () => void;
    listSide?: 'above' | 'below';
    /** False when the question was refused and has come back. */
    onSend: (question: Outgoing) => Promise<boolean>;
    answering?: boolean;
    onStop?: () => unknown;
    /** Begins a conversation by voice. */
    onTalk?: () => void;
    disabled?: boolean;
    children?: ReactNode;
    ref?: Ref<ComposerHandle>;
}

function calledSkill(text: string) {
    return /^\/([^\n/]{0,40})$/.exec(text)?.[1];
}

const TYPING_EVERY = 2500;
const CALL = /(^|\s)@/;
const NO_FILES: FileCard[] = [];
const EMPTY_SKILL = {
    about: '',
    instructions: '',
    fields: [],
    number: 0,
    shared: false,
    mine: false,
    author: '',
    updated_at: 0,
};
const touch = matchMedia('(pointer: coarse)');

export const Composer = memo(function Composer(props: ComposerProps) {
    const { draftKey, models, modelId, onSend, answering = false, disabled = false } = props;
    const { user, voice, internet } = usePage().props;
    // The text lives in the field itself: a letter must not cost a render.
    const [saved] = useState(() => {
        claimDrafts(user?.id);

        return readDraft(draftKey);
    });
    const [empty, setEmpty] = useState(!saved);
    const [enterKey] = usePreference<'send' | 'newline'>('enter', 'send');
    const input = useRef<HTMLTextAreaElement>(null);
    const draft = useRef<OpenDraft>(undefined);
    const place = useRef(draftKey);
    const picker = useRef<PickerHandle>(null);
    const attached = useAttachments(props.files ?? NO_FILES);
    const [skill, setSkill] = useState(props.skill ?? null);
    const [filled, setFilled] = useState<Filled>({});
    const [called, setCalled] = useState<string>();
    const [starting, setStarting] = useState<Asked>();
    const list = useRef<SkillListHandle>(null);
    const typedAt = useRef(0);
    const [callsAi, setCallsAi] = useState(() => CALL.test(saved));

    const free = useFree();
    const chosen = models.find((candidate) => candidate.id === modelId);
    const model = free?.ready ? free.model : chosen;
    const depths = useDepths(free ? undefined : chosen);
    const [wanted, setDepth] = useState<Depth>(props.depth ?? 'usual');
    const [choosing, setChoosing] = useState(false);
    // Only one free model answers.
    const together = free ? [] : models.filter((candidate) => props.compare.includes(candidate.id));
    const comparing = together.length > 1;
    const depth = !comparing && depths.includes(wanted) ? wanted : 'usual';
    const asked = comparing ? together : model ? [model] : [];
    const usesTools = asked.some((candidate) => candidate.uses_tools);
    const searches = props.web || depth === 'research';
    const uploading = attached.pending.length > 0;
    const lacks = skill ? missing(skill.fields, filled, attached.files.length) : undefined;
    const hasWords = !empty || attached.files.length > 0 || skill !== null;
    const canSend = hasWords && !lacks && !uploading && model !== undefined && !disabled && called === undefined;
    const talks =
        !answering && !hasWords && !disabled && !free && props.onTalk !== undefined && voice?.hears && voice.speaks;
    const blind = asked.some((candidate) => !candidate.sees_images) && attached.files.some(needsEyes);

    function noteChange() {
        draft.current?.note();
        showChange();
        if (props.room && input.current?.value.trim() && Date.now() - typedAt.current > TYPING_EVERY) {
            typedAt.current = Date.now();
            props.onTyping?.();
        }
    }

    function showChange() {
        const text = input.current?.value ?? '';
        setEmpty(!text.trim());
        setCalled(calledSkill(text));
        if (props.room) {
            setCallsAi(CALL.test(text));
        }
    }

    const showDraft = useEffectEvent(showChange);
    useEffect(() => {
        if (!input.current) {
            return;
        }
        if (place.current !== draftKey) {
            moveDraft(place.current, draftKey);
            place.current = draftKey;
        }
        const open = new OpenDraft(draftKey, input.current, showDraft);
        draft.current = open;
        open.show(readDraft(draftKey));

        return () => open.close();
    }, [draftKey]);

    useImperativeHandle(props.ref, () => ({
        focus: () => input.current?.focus(),
        attach: (files) => (files ? void attached.add(files) : picker.current?.open()),
        put({ text, files, skill: used, depth }) {
            const field = input.current;
            if (depth) {
                setDepth(depth);
            }
            attached.set((known) => [...known, ...files]);
            if (used) {
                // Its fields are filled in and stand in the text already.
                setSkill({ ...EMPTY_SKILL, ...used });
                setFilled({});
            }
            if (field) {
                field.value = field.value.trim() ? `${text}\n\n${field.value}` : text;
                field.focus();
                noteChange();
            }
        },
        use: (chosen) => handle.pick(chosen),
    }));

    const handle = {
        submit: (research?: Wish) => {
            const field = input.current;
            const text = field?.value.trim() ?? '';
            if (!field || !canSend) {
                return;
            }
            const words = skill ? [toWords(skill.fields, filled), text].filter(Boolean).join('\n\n') : text;
            const forAi = !props.room || skill !== null || CALL.test(text);
            // The words stay in the field until the person agrees to the price.
            if (depth === 'research' && forAi && !research) {
                setStarting({
                    text: words || skill?.title || '',
                    files: attached.files,
                    chatUid: props.chatUid,
                    temporary: props.temporary,
                    modelId,
                });

                return;
            }
            setStarting(undefined);
            field.value = '';
            noteChange();
            const question = {
                text: words || skill?.title || '',
                files: attached.files,
                depth,
                research,
                compare: comparing ? together.map((candidate) => candidate.id) : [],
                callsAi: forAi,
                pointed: props.pointed,
                ...(skill ? { skill: { uid: skill.uid, title: skill.title } } : {}),
            };
            const id = questionId(question);
            void draft.current?.leave(text, id, onSend({ ...question, id }));
            attached.set([]);
            setSkill(null);
            setFilled({});
            // A research takes a lot, so each one is asked for anew.
            if (wanted === 'research') {
                setDepth('usual');
            }
        },
        pick: (chosen: Skill) => {
            if (input.current) {
                input.current.value = '';
            }
            noteChange();
            setSkill(chosen);
            setFilled({});
        },
        callSkill: () => {
            const field = input.current;
            if (field) {
                field.value = field.value === '/' ? '' : '/';
                field.focus();
                noteChange();
            }
        },
        callAi: () => {
            const field = input.current;
            if (field) {
                field.value = CALL.test(field.value) ? field.value.replace(/(^|\s)@\s?/, '$1') : `@ ${field.value}`;
                field.focus();
                noteChange();
            }
        },
        dictate: (words: string) => {
            const field = input.current;
            if (field) {
                const before = field.value.slice(0, field.selectionStart);
                field.setRangeText(
                    before && !/\s$/.test(before) ? ` ${words}` : words,
                    field.selectionStart,
                    field.selectionEnd,
                    'end',
                );
                field.focus();
                noteChange();
            }
        },
        paste: (event: ClipboardEvent) => {
            if (event.clipboardData.files.length > 0) {
                event.preventDefault();
                void attached.add(event.clipboardData.files);
            }
        },
        keyDown: (event: KeyboardEvent) => {
            if (called !== undefined && !event.nativeEvent.isComposing && list.current?.keyDown(event)) {
                return;
            }
            if (event.key !== 'Enter' || event.nativeEvent.isComposing || event.shiftKey) {
                return;
            }
            const withModifier = event.ctrlKey || event.metaKey;
            if (withModifier || (enterKey === 'send' && !touch.matches)) {
                event.preventDefault();
                handle.submit();
            }
        },
    };

    const ways = {
        depths,
        value: depth,
        onChange: setDepth,
        onCompare: models.length > 1 && !free ? () => setChoosing(true) : undefined,
    };

    return (
        <form
            className="group/composer relative flex flex-col gap-2 rounded-4xl bg-card pt-3.5 pr-2.5 pb-2.5 pl-4 shadow-composer"
            onSubmit={(event) => {
                event.preventDefault();
                handle.submit();
            }}
        >
            {called !== undefined && (
                <SkillList
                    ref={list}
                    words={called}
                    side={props.listSide ?? 'above'}
                    onPick={handle.pick}
                    onClose={() => setCalled(undefined)}
                />
            )}
            {starting && (
                <ResearchStart asked={starting} onStart={handle.submit} onClose={() => setStarting(undefined)} />
            )}
            <DropArea onDrop={attached.add} />
            <FilePicker ref={picker} onPick={attached.add} />
            <div className="contents pointer-coarse:group-has-data-picker/composer:hidden">
                {skill && (
                    <SkillForm
                        skill={skill}
                        filled={filled}
                        onFill={setFilled}
                        onAttach={() => picker.current?.open()}
                        onClose={() => setSkill(null)}
                    />
                )}
                <AttachmentTray {...attached} />
                {props.pointed?.name && (
                    <p className="flex h-9 items-center gap-2 rounded-xl bg-brand-soft ps-3 pe-1 text-[13px] text-brand">
                        <MousePointerClickIcon className="size-4 shrink-0" />
                        <span className="min-w-0 flex-1 truncate font-medium">{props.pointed.name}</span>
                        <IconButton type="button" label={t('Let go of the selected part')} onClick={props.onLetGo}>
                            <XIcon />
                        </IconButton>
                    </p>
                )}
            </div>
            {choosing && (
                <CompareDialog
                    models={models}
                    chosen={together.map((candidate) => candidate.id)}
                    answerPercent={props.answerPercent}
                    onChoose={props.onCompareChange}
                    onClose={() => setChoosing(false)}
                />
            )}
            {blind && <BlindWarning />}
            <textarea
                ref={input}
                autoFocus={!touch.matches}
                rows={1}
                dir="auto"
                defaultValue={saved}
                disabled={disabled}
                aria-label={t('Message')}
                placeholder={
                    props.room
                        ? t('Write to everyone. For an answer from the AI put @')
                        : answering
                          ? t('Write on, the question will wait in line')
                          : skill
                            ? t('Add something in your own words')
                            : props.pointed?.name
                              ? t('Say what to change here')
                              : props.pointed
                                ? t('Click a part of it or say what to change')
                                : t('Ask or set a task')
                }
                className="field-sizing-content max-h-[40dvh] min-h-7 w-full resize-none bg-transparent pr-1.5 text-base leading-normal outline-none placeholder:text-muted-foreground"
                // React's own onChange misses a change after words were put in by voice.
                onInput={noteChange}
                onKeyDown={handle.keyDown}
                onPaste={handle.paste}
            />
            <div className="@container">
                <div className="flex items-center justify-end gap-1.5 @max-lg:gap-0.5 pointer-coarse:flex-wrap">
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <IconButton
                                    type="button"
                                    label={t('Add')}
                                    className="-ms-1.5 rounded-full pointer-coarse:size-11 @lg:hidden"
                                >
                                    <PlusIcon />
                                </IconButton>
                            }
                        />
                        <DropdownMenuContent side="top" className="w-72">
                            <DropdownMenuItem onClick={() => picker.current?.open()}>
                                <PaperclipIcon />
                                {t('Add files')}
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={handle.callSkill}>
                                <SquareSlashIcon />
                                {t('Skills')}
                            </DropdownMenuItem>
                            {usesTools && props.onConnectionsChange && (
                                <ConnectionItems
                                    chosen={props.connections ?? null}
                                    onChange={props.onConnectionsChange}
                                />
                            )}
                            {!comparing && <DepthSection {...ways} />}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <IconButton
                        type="button"
                        label={t('Add files')}
                        className="-ms-1.5 rounded-full pointer-coarse:size-11 @max-lg:hidden"
                        onClick={() => picker.current?.open()}
                    >
                        <PlusIcon />
                    </IconButton>
                    <IconButton
                        type="button"
                        label={t('Skills')}
                        className="rounded-full pointer-coarse:size-11 @max-lg:hidden"
                        onClick={handle.callSkill}
                    >
                        <SquareSlashIcon />
                    </IconButton>
                    {usesTools && internet && !free && (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-pressed={searches}
                            disabled={depth === 'research'}
                            aria-label={t('Internet')}
                            title={searches ? t('May search the internet') : t('Without the internet')}
                            className={cn(
                                'rounded-full pointer-coarse:h-11',
                                searches
                                    ? 'bg-brand-soft text-brand hover:bg-brand-soft hover:text-brand'
                                    : 'text-muted-foreground',
                            )}
                            onClick={() => props.onWebChange(!props.web)}
                        >
                            <GlobeIcon />
                            <span className="hidden @lg:inline">{t('Internet')}</span>
                        </Button>
                    )}
                    {comparing ? (
                        <CompareButton
                            count={together.length}
                            onOpen={() => setChoosing(true)}
                            onOff={() => props.onCompareChange([])}
                        />
                    ) : (
                        <DepthButton {...ways} />
                    )}
                    {usesTools && props.onConnectionsChange && (
                        <ConnectionsButton chosen={props.connections ?? null} onChange={props.onConnectionsChange} />
                    )}
                    {props.room && (
                        <IconButton
                            type="button"
                            label={t('Call the AI')}
                            aria-pressed={callsAi}
                            className={cn('rounded-full pointer-coarse:size-11', callsAi && 'bg-brand-soft text-brand')}
                            onClick={handle.callAi}
                        >
                            <AtSignIcon />
                        </IconButton>
                    )}
                    {props.children}
                    <span className="flex-1" />
                    <DictateButton draftKey={draftKey} onWords={handle.dictate} />
                    {!comparing && !free?.ready && (
                        <ModelPicker models={models} value={modelId} onChange={props.onModelChange} withSettings />
                    )}
                    {answering && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="rounded-full"
                            onClick={props.onStop}
                        >
                            <SquareIcon className="size-3! fill-current" />
                            <span className="@max-lg:sr-only">{t('Stop')}</span>
                        </Button>
                    )}
                    {talks && (
                        <Button
                            type="button"
                            variant="brand"
                            size="icon"
                            className="rounded-full"
                            aria-label={t('Talk by voice')}
                            title={t('Talk by voice')}
                            onClick={props.onTalk}
                        >
                            <AudioLinesIcon />
                        </Button>
                    )}
                    {(answering ? canSend : !talks) && (
                        <Button
                            type="submit"
                            variant="brand"
                            size={answering ? 'sm' : 'icon'}
                            className="rounded-full"
                            disabled={!canSend}
                            title={lacks && t('Fill in: :name', { name: lacks.label })}
                            aria-label={answering ? t('Add to the line') : t('Send')}
                        >
                            {answering ? <PlusIcon /> : <ArrowUpIcon />}
                            {answering && <span className="pointer-coarse:@max-lg:sr-only">{t('In line')}</span>}
                        </Button>
                    )}
                </div>
            </div>
        </form>
    );
});

interface QueueProps {
    questions: Waiting[];
    paused: boolean;
    reason: string | null;
    onEdit: (question: Waiting) => void;
    onRemove: (id: string) => void;
    onResume: () => void;
}

export function Queue({ questions, paused, reason, onEdit, onRemove, onResume }: QueueProps) {
    if (questions.length === 0) {
        return null;
    }

    return (
        <section className="mx-4 -mb-5 rounded-t-2xl bg-muted px-4 pt-2.5 pb-7 text-[13.5px]">
            <header className="flex min-h-7 items-center justify-between gap-3">
                <h2 className="font-medium">{t('Next in line')}</h2>
                {paused ? (
                    <Button variant="outline" size="xs" onClick={onResume}>
                        {t('Continue')}
                    </Button>
                ) : (
                    <span className="truncate text-muted-foreground">{t('one by one, Stop pauses them')}</span>
                )}
            </header>
            {paused && reason && <p className="pb-1 text-muted-foreground">{reason}</p>}
            <ol className="max-h-36 overflow-y-auto">
                {questions.map((question) => (
                    <li key={question.id} className="flex items-center gap-1">
                        <button
                            type="button"
                            className="min-w-0 flex-1 truncate rounded-md py-1.5 text-start pointer-coarse:min-h-11"
                            title={t('Edit')}
                            onClick={() => onEdit(question)}
                        >
                            {question.text || question.files.map((file) => file.name).join(', ')}
                        </button>
                        <IconButton label={t('Remove from the line')} onClick={() => onRemove(question.id)}>
                            <XIcon />
                        </IconButton>
                    </li>
                ))}
            </ol>
        </section>
    );
}
