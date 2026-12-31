import { Head, Link, router, usePage } from '@inertiajs/react';
import { ChevronDownIcon, FolderIcon, ImageIcon, MessagesSquareIcon, RepeatIcon, SquareSlashIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { toast } from 'sonner';

import { Bar } from '@/components/app-layout';
import { startChatIn } from '@/components/chat/chat-menu';
import { DepthNote } from '@/components/chat/depth';
import { TemporaryNote, TemporarySwitch } from '@/components/chat/temporary';
import { Composer, type ComposerHandle } from '@/components/chat/composer';
import { beginTalk, Talk } from '@/components/chat/talk';
import { Bubble, QuestionFiles, Thinking } from '@/components/chat/bubble';
import { PlanOver } from '@/components/plan-over';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { reason, send, sendQuestion } from '@/lib/http';
import { t } from '@/lib/i18n';
import { onOpenedFiles, takeShared } from '@/lib/installed';
import { forgetOver, report, useFree } from '@/lib/plan';
import { usePreference } from '@/lib/storage';
import { useWide } from '@/lib/use-wide';
import { questionEnded, questionId } from '@/lib/use-chat';
import type { FileCard, Model, Outgoing, Skill, SkillDraft } from '@/types';

const NEWCOMER_CHATS = 3;

interface NewProps {
    models: Model[];
    answer_percent: number | null;
    folder_id: number | null;
    files: FileCard[];
    skill: Skill | null;
    own: Skill[];
    ready: SkillDraft[];
}

export default function New({ models, answer_percent, folder_id, files, skill, own, ready }: NewProps) {
    const { user, sidebar } = usePage().props;
    // Without a real name Clerk leaves us the beginning of the address, and nobody is called that.
    const name = user && !user.email.startsWith(`${user.name}@`) ? user.name.split(' ')[0] : undefined;
    const [lastModel, setLastModel] = usePreference<string>('model', '');
    const [picked, setPicked] = useState<number>();
    const [web, setWeb] = usePreference<'on' | 'off'>('web', 'on');
    const [connections, setConnections] = useState<string[] | null>(null);
    const [compare, setCompare] = useState<number[]>([]);
    const [talking, setTalking] = useState(false);
    const [temporary, setTemporary] = useState(false);
    const [asked, setAsked] = useState<Outgoing>();
    const taking = useRef(false);
    const wide = useWide();
    const composer = useRef<ComposerHandle>(null);
    const free = useFree();

    const folders = sidebar?.folders ?? [];
    const folder = folders.find((candidate) => candidate.id === folder_id);
    const model =
        models.find((candidate) => candidate.id === picked) ??
        models.find((candidate) => candidate.main) ??
        models.find((candidate) => String(candidate.id) === lastModel) ??
        models[0];

    const canAsk = models.length > 0;
    const isNewcomer = (sidebar?.chats.length ?? 0) < NEWCOMER_CHATS;
    useEffect(() => {
        if (canAsk) {
            void takeShared().then((shared) => {
                if (shared?.text) {
                    composer.current?.put({ text: shared.text, files: [] });
                }
                composer.current?.attach(shared?.files ?? []);
            });
            onOpenedFiles((opened) => composer.current?.attach(opened));
        }
    }, [canAsk]);

    const begin = (text: string) => () => composer.current?.put({ text: `${text} `, files: [] });

    async function take(draft: SkillDraft) {
        if (taking.current) {
            return;
        }
        taking.current = true;
        try {
            const { uid } = await send<{ uid: string }>('POST', '/skills', draft);
            composer.current?.use({
                ...draft,
                uid,
                number: 1,
                shared: false,
                mine: true,
                author: user?.name ?? '',
                updated_at: Date.now(),
            });
            router.reload({ only: ['own', 'ready'] });
        } catch (error) {
            toast.error(reason(error));
        }
        taking.current = false;
    }

    async function start(question: Outgoing) {
        const { text: content } = question;
        const uids = question.files.map((file) => file.uid);
        const client_id = questionId(question);
        setAsked(question);
        try {
            const { uid } = await sendQuestion<{ uid: string }>('/chats', {
                free: free?.ready,
                client_id,
                content,
                files: uids,
                skill: question.skill?.uid,
                web: web === 'on',
                connections,
                folder_id,
                model_id: model?.id,
                aloud: question.aloud,
                depth: question.depth,
                research: question.research,
                compare: question.compare,
                temporary,
            });
            questionEnded(client_id, question, true);
            forgetOver();
            router.visit(`/c/${uid}`);

            return true;
        } catch (error) {
            questionEnded(client_id, question, false);
            // The field takes the focus only when it is on the page again.
            flushSync(() => setAsked(undefined));
            composer.current?.put(question);
            report(error);

            return false;
        }
    }

    return (
        <>
            <Head title={t('New chat')} />
            {talking && <Talk onSay={start} onClose={() => setTalking(false)} />}
            <Bar>
                {folders.length > 0 && (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <Button variant="ghost" size="sm" className="-ms-2 max-w-60 pointer-coarse:shrink" />
                            }
                        >
                            <FolderIcon />
                            <span className="truncate">{folder?.name ?? t('No folder')}</span>
                            <ChevronDownIcon />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent className="max-h-[min(20rem,var(--available-height))] w-56">
                            <DropdownMenuRadioGroup
                                value={folder_id ?? 0}
                                onValueChange={(id: number) => startChatIn(id || null)}
                            >
                                <DropdownMenuRadioItem closeOnClick value={0}>
                                    {t('No folder')}
                                </DropdownMenuRadioItem>
                                {folders.map((item) => (
                                    <DropdownMenuRadioItem closeOnClick key={item.id} value={item.id}>
                                        <span className="truncate">{item.name}</span>
                                    </DropdownMenuRadioItem>
                                ))}
                            </DropdownMenuRadioGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
                {/* A folder keeps its chats, so a chat inside it cannot be temporary. */}
                {canAsk && !folder && asked === undefined && <TemporarySwitch on={temporary} onChange={setTemporary} />}
            </Bar>
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:px-6">
                {asked !== undefined && (
                    <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-6 px-2 pt-2">
                        <div className="flex flex-col items-end gap-1">
                            <DepthNote depth={asked.depth} />
                            <QuestionFiles files={asked.files} />
                            {asked.text && <Bubble text={asked.text} />}
                        </div>
                        <Thinking />
                    </div>
                )}
                <div
                    hidden={asked !== undefined}
                    className="mx-auto flex w-full max-w-[760px] flex-1 flex-col justify-end gap-8 md:justify-start md:pt-[17dvh]"
                >
                    <div className="my-auto flex flex-col gap-3 md:my-0">
                        <h1 className="px-2 text-center text-[clamp(26px,4vw,34px)] leading-tight font-semibold tracking-tight text-balance">
                            {models.length === 0
                                ? t('The models are on their way')
                                : temporary
                                  ? t('Temporary chat')
                                  : name
                                    ? t('What shall we do, :name?', { name })
                                    : t('What shall we do?')}
                        </h1>
                        {temporary && <TemporaryNote />}
                    </div>
                    {models.length === 0 ? (
                        <NoModels />
                    ) : (
                        <div className="group/new flex flex-col">
                            <PlanOver />
                            <Composer
                                ref={composer}
                                temporary={temporary}
                                draftKey={temporary ? 'temporary:new' : `new:${folder_id ?? 0}`}
                                models={models}
                                modelId={model?.id ?? null}
                                onModelChange={(id) => {
                                    setPicked(id);
                                    setLastModel(String(id));
                                }}
                                web={web === 'on'}
                                onWebChange={(on) => setWeb(on ? 'on' : 'off')}
                                connections={connections}
                                onConnectionsChange={setConnections}
                                compare={compare}
                                onCompareChange={setCompare}
                                answerPercent={answer_percent}
                                files={files}
                                skill={skill}
                                listSide={wide ? 'below' : 'above'}
                                onSend={start}
                                onTalk={async () => setTalking(await beginTalk())}
                            />
                            {!temporary && (
                                <div className="mt-4 flex flex-wrap justify-center gap-2 group-has-data-skill/new:hidden max-md:order-first max-md:mt-0 max-md:mb-4">
                                    {own.map((item) => (
                                        <Button
                                            key={item.uid}
                                            variant="outline"
                                            size="sm"
                                            onClick={() => composer.current?.use(item)}
                                        >
                                            <SquareSlashIcon />
                                            <span className="max-w-48 truncate">{item.title}</span>
                                        </Button>
                                    ))}
                                    {ready.map((draft) => (
                                        <Button
                                            key={draft.title}
                                            variant="outline"
                                            size="sm"
                                            onClick={() => take(draft)}
                                        >
                                            <SquareSlashIcon />
                                            {draft.title}
                                        </Button>
                                    ))}
                                    {isNewcomer && (
                                        <>
                                            {!free && (
                                                <>
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        onClick={begin(t('Draw a picture:'))}
                                                    >
                                                        <ImageIcon />
                                                        {t('Draw a picture')}
                                                    </Button>
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        nativeButton={false}
                                                        render={<Link href="/loops/new" />}
                                                    >
                                                        <RepeatIcon />
                                                        {t('Hand over what repeats')}
                                                    </Button>
                                                </>
                                            )}
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                nativeButton={false}
                                                render={<Link href="/settings/data" />}
                                            >
                                                <MessagesSquareIcon />
                                                {t('Bring chats from ChatGPT or Claude')}
                                            </Button>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>
        </>
    );
}

function NoModels() {
    return (
        <p className="text-center text-muted-foreground">{t('No models are connected yet, so chats cannot start.')}</p>
    );
}
