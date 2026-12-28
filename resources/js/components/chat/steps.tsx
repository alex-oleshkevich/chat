import {
    AudioLinesIcon,
    BookOpenIcon,
    BrainIcon,
    ChevronDownIcon,
    FileSearchIcon,
    FileTextIcon,
    FolderSearchIcon,
    HistoryIcon,
    GlobeIcon,
    ImageIcon,
    LayersIcon,
    MusicIcon,
    NotebookPenIcon,
    PencilIcon,
    PlugIcon,
    RepeatIcon,
    TerminalIcon,
    TriangleAlertIcon,
    type LucideIcon,
    VideoIcon,
} from 'lucide-react';
import { useState } from 'react';

import { Spinner } from '@/components/ui/spinner';
import { t, tn } from '@/lib/i18n';
import type { Step } from '@/types';
import { cn } from 'cn';

const ICONS: Record<string, LucideIcon> = {
    web_search: GlobeIcon,
    search_folder: FolderSearchIcon,
    search_past: HistoryIcon,
    read_page: BookOpenIcon,
    read_file: FileSearchIcon,
    read_earlier: FileSearchIcon,
    make_image: ImageIcon,
    make_sound: AudioLinesIcon,
    make_music: MusicIcon,
    make_video: VideoIcon,
    make_pdf: FileTextIcon,
    create_artifact: LayersIcon,
    read_artifact: FileSearchIcon,
    edit_artifact: PencilIcon,
    remember: BrainIcon,
    forget: BrainIcon,
    plan_loop: RepeatIcon,
    keep_finding: NotebookPenIcon,
    run_code: TerminalIcon,
};

/** The folder whose memory has got the line. The answer of the tool may be cut, so only its beginning is read. */
function folderOf(step: Step): string | undefined {
    const name = /^\{"folder":("(?:[^"\\]|\\.)*")/.exec(step.detail?.output ?? '')?.[1];

    return name && (JSON.parse(name) as string);
}

function words(step: Step): string {
    const running = step.status === 'running';
    switch (step.tool) {
        case 'web_search':
            return running ? t('Searching the internet') : t('Searched the internet');
        case 'search_folder':
            return running ? t('Looking in the folder') : t('Looked in the folder');
        case 'search_past':
            return running ? t('Looking in your chats and files') : t('Looked in your chats and files');
        case 'read_page':
            return running ? t('Reading a page') : t('Read a page');
        case 'read_file':
            return running ? t('Reading a file') : t('Read a file');
        case 'read_earlier':
            return running ? t('Reading the beginning of the chat') : t('Read the beginning of the chat');
        case 'make_image':
            return running ? t('Drawing') : t('Drew a picture');
        case 'make_sound':
            return running ? t('Recording') : t('Recorded');
        case 'make_music':
            return running ? t('Composing') : t('Composed');
        case 'make_video':
            return running ? t('Ordering a video') : t('Ordered a video');
        case 'make_pdf':
            return running ? t('Making a PDF') : t('Made a PDF');
        case 'create_artifact':
            return running ? t('Making') : t('Made');
        case 'read_artifact':
            return running ? t('Looking at the current version') : t('Looked at the current version');
        case 'edit_artifact':
            return running ? t('Changing') : t('Changed');
        case 'remember': {
            const folder = folderOf(step);
            if (folder && !running) {
                return t('Remembered in the folder “:folder”', { folder });
            }

            return running ? t('Remembering') : t('Remembered');
        }
        case 'forget':
            return running ? t('Forgetting') : t('Forgot');
        case 'plan_loop':
            return running ? t('Preparing a task') : t('Prepared a task');
        case 'keep_finding':
            return running ? t('Noting a finding') : t('Noted a finding');
        case 'run_code':
            return running ? t('Running a program') : t('Ran a program');
        default: {
            const [, service, action] = step.tool.split('/');

            return service ? `${service}: ${action}` : step.tool.replaceAll('_', ' ');
        }
    }
}

/** What fits in one row on a wide screen. */
const SHORT_TITLE = 60;
/** The server keeps no more of a title. */
const LONGEST_TITLE = 300;

/** Tools answer to the model, mostly in JSON. A person needs only the reason of a failure. */
function reasonOf(step: Step) {
    const output = step.status === 'failed' ? (step.detail?.output?.trim() ?? '') : '';

    return /^[[{]/.test(output) ? '' : output;
}

function StepRow({ step }: { step: Step }) {
    const Icon = ICONS[step.tool] ?? PlugIcon;
    const [open, setOpen] = useState(false);
    const failed = step.status === 'failed';
    const why = reasonOf(step);
    const code = step.detail?.code;
    const opens = why !== '' || code !== undefined || step.title.length > SHORT_TITLE;

    return (
        <li>
            <button
                type="button"
                disabled={!opens}
                aria-expanded={opens ? open : undefined}
                className={cn(
                    'flex min-h-8 w-full gap-2.5 text-start text-muted-foreground enabled:hover:text-foreground',
                    open ? 'items-start py-1.5 [&>svg]:mt-0.5' : 'items-center',
                )}
                onClick={() => setOpen(!open)}
            >
                {step.status === 'running' ? (
                    <Spinner className="size-4 shrink-0 text-brand" />
                ) : failed ? (
                    <TriangleAlertIcon className="size-4 shrink-0 text-destructive" />
                ) : (
                    <Icon className="size-4 shrink-0" />
                )}
                <span className="shrink-0">{words(step)}</span>
                {step.title && (
                    <span className={cn('min-w-0 text-foreground', open ? 'wrap-anywhere' : 'truncate')}>
                        {step.title}
                        {step.title.length >= LONGEST_TITLE && '…'}
                    </span>
                )}
                {failed && <span className="shrink-0 text-destructive">{t('did not work')}</span>}
                {step.status === 'refused' && <span className="shrink-0">{t('you said no')}</span>}
            </button>
            {open && code && <Program code={code} printed={failed ? '' : (step.detail?.output ?? '')} />}
            {open && why && <p className="mb-2 ps-6.5 text-[13px] wrap-anywhere text-muted-foreground">{why}</p>}
        </li>
    );
}

/** What the model counted with, so that the numbers can be checked. */
function Program({ code, printed }: { code: string; printed: string }) {
    const block =
        'max-h-72 overflow-auto rounded-xl bg-muted px-3 py-2 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap wrap-anywhere';

    return (
        <div className="mb-2 flex flex-col gap-2 ps-6.5">
            <pre tabIndex={0} aria-label={t('Program')} className={block}>
                {code}
            </pre>
            {printed && (
                <pre tabIndex={0} aria-label={t('What it printed')} className={cn(block, 'text-muted-foreground')}>
                    {printed}
                </pre>
            )}
        </div>
    );
}

export function Steps({ steps: all, growing }: { steps: Step[]; growing: boolean }) {
    const [open, setOpen] = useState(false);
    // A card or a form speaks for itself.
    const steps = all.filter(
        (step) => step.status !== 'asking' && step.tool !== 'show_form' && step.tool !== 'show_card',
    );
    if (steps.length === 0) {
        return null;
    }
    const last = steps[steps.length - 1];
    if (steps.length === 1) {
        return (
            <ul className="text-[14px]">
                <StepRow step={last} />
            </ul>
        );
    }

    return (
        <div className="text-[14px]">
            <button
                type="button"
                aria-expanded={open}
                className="flex min-h-8 max-w-full items-center gap-2 text-muted-foreground hover:text-foreground"
                onClick={() => setOpen(!open)}
            >
                {growing && last.status === 'running' && <Spinner className="size-4 text-brand" />}
                <span className="truncate">
                    {growing
                        ? `${words(last)} ${last.title}`
                        : tn(steps.length, 'Done in :count step', 'Done in :count steps')}
                </span>
                <ChevronDownIcon className={open ? 'size-4 shrink-0 rotate-180' : 'size-4 shrink-0'} />
            </button>
            {open && (
                <ul className="ms-1.5 border-s ps-4">
                    {steps.map((step) => (
                        <StepRow key={step.call_id} step={step} />
                    ))}
                </ul>
            )}
        </div>
    );
}
