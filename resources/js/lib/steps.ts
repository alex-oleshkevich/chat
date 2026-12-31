import { t } from '@/lib/i18n';
import type { Message, Step } from '@/types';

/** The folder whose memory has got the line. The answer of the tool may be cut, so only its beginning is read. */
function folderOf(step: Step): string | undefined {
    const name = /^\{"folder":("(?:[^"\\]|\\.)*")/.exec(step.detail?.output ?? '')?.[1];

    return name && (JSON.parse(name) as string);
}

export function stepWords(step: Step): string {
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
        case 'look_at_picture':
            return running ? t('Looking at a picture') : t('Looked at a picture');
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

/** Why the answer ended as it did, or nothing when it is whole. */
/** `alone`: there is no other model to choose. */
export function problemWords(message: Message, alone = false) {
    switch (message.status) {
        case 'stopped':
            return t('Stopped.');
        case 'truncated':
            return t('The answer reached the length limit of this model.');
        case 'interrupted':
            return t('The answer was interrupted on our side.');
        case 'failed':
            break;
        default:
            return null;
    }

    const kind = message.error_code ?? '';
    if (alone && !['refused', 'empty', 'request_rejected', 'used_up', 'no_credit'].includes(kind)) {
        return t('Try again in a minute.');
    }

    switch (kind) {
        case 'rate_limited':
            return t('This model is busy right now. Try again in a minute or choose another one.');
        case 'refused':
            return t('The model declined to answer this.');
        case 'empty':
            return t('The model returned nothing.');
        case 'request_rejected':
            return t('This model could not take the request. The chat may be too long for it.');
        case 'used_up':
            return t('This answer took all it may spend, so it stopped here.');
        case 'nothing_found':
            return t('Nothing was found on the internet.');
        case 'no_credit':
            return t('Models do not answer because of a problem on our side. Your question is kept, try again later.');
        case 'provider_down':
            return t('The model does not respond. Try again or choose another one.');
        default:
            return t('This model is not available right now. Choose another one.');
    }
}
