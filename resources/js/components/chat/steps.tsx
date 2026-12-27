import {
    AudioLinesIcon,
    BookOpenIcon,
    BrainIcon,
    ChevronDownIcon,
    FileSearchIcon,
    FolderSearchIcon,
    HistoryIcon,
    GlobeIcon,
    ImageIcon,
    LayersIcon,
    MusicIcon,
    PencilIcon,
    PlugIcon,
    RepeatIcon,
    TriangleAlertIcon,
    type LucideIcon,
    VideoIcon,
} from 'lucide-react';
import { useState } from 'react';

import { Spinner } from '@/components/ui/spinner';
import { t, tn } from '@/lib/i18n';
import type { Step } from '@/types';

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
    create_artifact: LayersIcon,
    read_artifact: FileSearchIcon,
    edit_artifact: PencilIcon,
    remember: BrainIcon,
    forget: BrainIcon,
    plan_loop: RepeatIcon,
};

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
        case 'create_artifact':
            return running ? t('Making') : t('Made');
        case 'read_artifact':
            return running ? t('Looking at the current version') : t('Looked at the current version');
        case 'edit_artifact':
            return running ? t('Changing') : t('Changed');
        case 'remember':
            return running ? t('Remembering') : t('Remembered');
        case 'forget':
            return running ? t('Forgetting') : t('Forgot');
        case 'plan_loop':
            return running ? t('Preparing a loop') : t('Prepared a loop');
        default: {
            const [, service, action] = step.tool.split('/');

            return service ? `${service}: ${action}` : step.tool.replaceAll('_', ' ');
        }
    }
}

function StepRow({ step }: { step: Step }) {
    const Icon = ICONS[step.tool] ?? PlugIcon;
    const [open, setOpen] = useState(false);
    const failed = step.status === 'failed';

    return (
        <li>
            <button
                type="button"
                disabled={!step.detail}
                aria-expanded={step.detail ? open : undefined}
                className="flex min-h-8 w-full items-center gap-2.5 text-start text-muted-foreground enabled:hover:text-foreground"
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
                {step.title && <span className="truncate text-foreground">{step.title}</span>}
                {failed && <span className="shrink-0 text-destructive">{t('did not work')}</span>}
                {step.status === 'refused' && <span className="shrink-0">{t('you said no')}</span>}
            </button>
            {open && step.detail && (
                <pre className="mb-2 max-h-72 overflow-auto rounded-xl bg-muted px-4 py-3 font-mono text-xs leading-relaxed wrap-anywhere whitespace-pre-wrap">
                    {step.detail.output}
                </pre>
            )}
        </li>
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
