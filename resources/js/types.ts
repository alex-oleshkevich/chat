import type { Card } from '@/components/cards/types';
import type { Cadence } from '@/lib/cadence';

export type Role = 'owner' | 'admin' | 'member';

export interface ChatItem {
    uid: string;
    title: string;
    folder_id: number | null;
    pinned: boolean;
    answering: boolean;
    updated_at: number;
    mine: boolean;
    guests: number;
    forked: boolean;
    /** A task by schedule made it. */
    by_task: boolean;
    /** The chat it stands under in the list. */
    under: string | null;
}

/** A chat that was started from a message of another one. */
export interface Fork {
    message_id: number;
    uid: string;
    title: string;
}

export interface Folder {
    id: number;
    name: string;
    instructions: string;
}

export interface FolderMemory {
    text: string;
    /** The chats of the folder also know the memory for all chats. */
    sees_common: boolean;
    updated_at: number;
}

export interface Model {
    id: number;
    name: string;
    sees_images: boolean;
    uses_tools: boolean;
    /** Can be asked to think longer. */
    thinks: boolean;
    maker: string;
    /** In the short list of this person. */
    shown: boolean;
    /** New chats of this person start with it. */
    main: boolean;
    /** How many times more an answer takes from the plan than one of the first model. */
    weight: number;
}

/** A connected model as the admin area sees it. */
export interface ServiceModel extends Model {
    provider_id: number;
    provider_name: string;
    kind: ProviderKind;
    slug: string;
    input_pico: number;
    output_pico: number;
    long_after_tokens: number | null;
    long_multiplier: number;
    is_default: boolean;
    /** Open to people. */
    featured: boolean;
    purpose: Purpose;
    unit_nano: number | null;
    checked_at: number | null;
    problem: string | null;
}

export type Purpose = 'chat' | 'image' | 'video' | 'speech' | 'transcription' | 'embedding' | 'music';

export type FileKind = 'image' | 'video' | 'audio' | 'pdf' | 'sheet' | 'document' | 'text' | 'other';

export interface FileCard {
    uid: string;
    name: string;
    kind: FileKind;
    mime: string;
    bytes: number;
    width: number | null;
    height: number | null;
    note: string | null;
    origin: 'upload' | 'generated' | 'edited';
}

export interface Step {
    call_id: string;
    seq: number;
    tool: string;
    title: string;
    status: 'running' | 'asking' | 'done' | 'failed' | 'refused';
    detail: { input?: string; output?: string; code?: string; ask?: Ask; form?: Form; card?: Card } | null;
}

export interface Ask {
    title: string;
    rows: { label: string; value: string }[];
    to: string;
    destroys: boolean;
    seen_by_all: boolean;
}

export interface FormPart {
    id: string;
    component: string;
    [property: string]: unknown;
}

export interface Form {
    components: FormPart[];
    data?: Record<string, unknown>;
    action?: string;
}

export interface Connection {
    uid: string;
    name: string;
    url: string;
    icon: string;
    logo: string;
    /** Our list has this very address, not only its site. */
    listed: boolean;
    auth: 'none' | 'key' | 'oauth';
    status: 'ok' | 'login' | 'down';
    problem: string | null;
    shared: boolean;
    in_chats: boolean;
    in_rooms: boolean;
    in_loops: boolean;
    checked_at: number | null;
    mine: boolean;
    owner: string;
}

/** A service we offer to connect. */
export interface Offer {
    name: string;
    url: string;
    icon: string;
    logo?: string;
    about: string;
    group: string;
    on: boolean;
    /** Empty means everywhere. */
    countries: string[];
}

export interface ScreenLink {
    call_id: string;
    connection: string;
    host: string;
    height: number | null;
}

export interface FormAnswer {
    label: string;
    value: string;
}

export type ArtifactKind = 'page' | 'document' | 'sheet' | 'drawing' | 'diagram' | 'code';

export interface ArtifactLink {
    uid: string;
    title: string;
    kind: ArtifactKind;
    number: number;
}

export interface Artifact {
    uid: string;
    kind: ArtifactKind;
    title: string;
    access: 'private' | 'workspace' | 'link';
    starred: boolean;
    chat_uid: string | null;
    token: string | null;
    mine: boolean;
    number: number;
    content: string;
    updated_at: number;
}

export interface ArtifactVersion {
    number: number;
    note: string;
    author: string;
    created_at: number;
}

export interface ArtifactComment {
    id: number;
    /** The path to the element in the page. */
    place: string;
    text: string;
    author: string;
    mine: boolean;
    created_at: number;
}

export interface OpenedArtifact {
    artifact: Artifact;
    versions: ArtifactVersion[];
    comments: ArtifactComment[];
    /** Colors of the brand. */
    brand: string[];
}

export type ProviderKind = 'openrouter' | 'openai' | 'anthropic' | 'deepseek' | 'xai' | 'compatible';

export type MessageStatus = 'done' | 'streaming' | 'stopped' | 'truncated' | 'interrupted' | 'failed';

export interface Message {
    id: number;
    parent_id: number | null;
    client_id: string | null;
    /** A task by schedule asked this, and the content is only its title. */
    by_task: boolean;
    role: 'user' | 'assistant';
    content: string;
    status: MessageStatus;
    error_code: string | null;
    model_id: number | null;
    model_name: string | null;
    /** The model that was asked first and did not answer. */
    stands_in_for: string | null;
    depth: Depth;
    created_at: number;
    duration_ms: number | null;
    versions: number[];
    /** Set when other models answered the same question together with this one. */
    comparison: { id: number; place: number; picked_id: number | null; decided: boolean } | null;
    files: FileCard[];
    steps: Step[];
    sources: { number: number; url: string; title: string }[];
    artifacts: ArtifactLink[];
    skill: string | null;
    user_id: number | null;
    author: string | null;
    form: { call_id: string; answers: FormAnswer[] } | null;
    pointed: Pick<Pointed, 'artifact' | 'title' | 'name'> | null;
    screens: ScreenLink[];
    /** Ordered videos that are not here yet. */
    videos: { id: number; title: string; failed: boolean }[];
    /** What the model knows of the chat up to this message, when it no longer reads it whole. */
    summary: string | null;
    /** What the person who looks thinks of this answer. An answer that comes live has none yet. */
    rating?: boolean | null;
    research: {
        state: 'searching' | 'writing' | 'done' | 'stopped' | 'failed';
        size: ResearchSize;
        /** The search ended early, so it can go on. */
        incomplete: boolean;
        /** The last part with a note. */
        part: number | null;
        parts: number | null;
    } | null;
}

/** The artifact open beside the chat and the part of it the question is about. */
export interface Pointed {
    artifact: string;
    title: string;
    /** Empty when the whole artifact is meant. */
    name: string;
    place?: string;
    html?: string;
    words?: string;
}

/** How much work the person wants from an answer. */
export type Depth = 'usual' | 'think' | 'research';

export type ResearchSize = 'short' | 'usual' | 'detailed';

export type ResearchLevel = 'less' | 'usual' | 'more';

/** The parts of a research and what is taken for granted in it. */
export interface Outline {
    parts: string[];
    assumptions: string[];
}

/** What the person chose before a research. */
export interface Wish {
    size: ResearchSize;
    money: ResearchLevel;
    time: ResearchLevel;
    /** The model that searches. */
    model_id?: number;
    /** The ceiling the person saw, in thousandths of the plan. */
    share: number;
    plan?: Outline;
}

export interface Outgoing {
    id?: string;
    text: string;
    files: FileCard[];
    depth?: Depth;
    research?: Wish;
    /** The models that answer together. */
    compare?: number[];
    pointed?: Pointed;
    skill?: { uid: string; title: string };
    form?: Message['form'];
    /** False when the words are only for the people in a shared chat. */
    callsAi?: boolean;
    /** Said by voice, and the answer will be heard and not read. */
    aloud?: boolean;
}

/** Where the answers of a comparison differ. */
export interface Differences {
    answers: number[];
    rows: {
        about: string;
        /** One entry for every answer. An empty quote means the words were not found in it. */
        said: { words: string; quote: string }[];
        /** The number of the answer that stands alone. Zero when none does. */
        odd: number;
    }[];
}

export interface MessagePage {
    messages: Message[];
    /** The other answers of the comparisons among these messages. */
    beside: Message[];
    has_more: boolean;
    cursor: number;
}

/** The free answers of a person whose plan is used up. */
export interface FreeOffer {
    model: Pick<Model, 'name' | 'sees_images' | 'uses_tools'>;
    agreed: boolean;
    left: number;
}

export interface SharedProps {
    [key: string]: unknown;
    name: string;
    locale: string;
    /** The currency of the prices of plans. */
    currency: 'USD' | 'BYN';
    status: string | null;
    /** People may work on their own keys of the providers. */
    own_keys_open: boolean;
    /** The worker of the browser gave a saved copy of the page. */
    saved_at?: number;
    /** A page saved before the drafts had an owner has no id. */
    user: { id?: number; name: string; email: string; timezone: string | null } | null;
    admin?: { id: number; name: string; email: string } | null;
    workspace?: { id: number; name: string; role: Role; all: { id: number; name: string; role: Role }[] };
    voice?: { hears: boolean; speaks: boolean };
    /** The service has a way to search the internet. */
    internet?: boolean;
    plan?: {
        computer: boolean;
        name: string | null;
        percent: number;
        until: number | null;
        own_keys: boolean;
        /** Nothing more can be paid from it. */
        over: boolean;
        free: FreeOffer | null;
    };
    sidebar?: {
        chats: ChatItem[];
        folders: Folder[];
        /** Links of what the person has not seen or decided yet. */
        news: string[];
    };
}

export interface Loop {
    uid: string;
    title: string;
    prompt: string;
    model_id: number | null;
    web: boolean;
    cadence: Cadence;
    timezone: string;
    only_changes: boolean;
    /** What the fields of its skill were filled with, by label. */
    filled: Record<string, string>;
    state: 'on' | 'paused' | 'stopped';
    next_at: number | null;
}

export type RunStatus = 'running' | 'done' | 'same' | 'failed';

export interface SkillField {
    label: string;
    kind: 'line' | 'text' | 'choice' | 'file';
    required: boolean;
    options: string[];
}

export interface SkillDraft {
    title: string;
    about: string;
    instructions: string;
    fields: SkillField[];
}

export interface Skill extends SkillDraft {
    uid: string;
    number: number;
    shared: boolean;
    mine: boolean;
    author: string;
    updated_at: number;
}

export interface PlanCard {
    id: number;
    name: string;
    price_cents: number;
    files_gb: number;
    loops: number;
    answers: number;
    pictures: number | null;
    on_sale: boolean;
}
