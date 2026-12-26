import type { Cadence } from '@/lib/cadence';

export type Role = 'owner' | 'admin' | 'member';

export interface ChatItem {
    uid: string;
    title: string;
    folder_id: number | null;
    pinned: boolean;
    answering: boolean;
    updated_at: number;
}

export interface Folder {
    id: number;
    name: string;
    instructions: string;
}

export interface Model {
    id: number;
    provider_id: number;
    provider_name: string;
    kind: ProviderKind;
    slug: string;
    name: string;
    input_pico: number;
    output_pico: number;
    long_after_tokens: number | null;
    long_multiplier: number;
    is_default: boolean;
    purpose: Purpose;
    sees_images: boolean;
    uses_tools: boolean;
    unit_nano: number | null;
    checked_at: number | null;
    problem: string | null;
}

export type Purpose = 'chat' | 'image' | 'video' | 'speech' | 'transcription' | 'embedding';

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
    detail: { input: string; output: string } | null;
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

export interface OpenedArtifact {
    artifact: Artifact;
    versions: ArtifactVersion[];
}

export type ProviderKind = 'openrouter' | 'openai' | 'anthropic' | 'compatible';

export type MessageStatus = 'done' | 'streaming' | 'stopped' | 'truncated' | 'interrupted' | 'failed';

export interface Message {
    id: number;
    parent_id: number | null;
    client_id: string | null;
    role: 'user' | 'assistant';
    content: string;
    status: MessageStatus;
    error_code: string | null;
    model_id: number | null;
    model_name: string | null;
    created_at: number;
    duration_ms: number | null;
    provider_name: string | null;
    cost_nano: number | null;
    estimated: boolean;
    input_tokens: number | null;
    output_tokens: number | null;
    versions: number[];
    files: FileCard[];
    steps: Step[];
    sources: { number: number; url: string; title: string }[];
    artifacts: ArtifactLink[];
    extras: { kind: string; model: string; cost_nano: number }[];
    skill: string | null;
}

/** What a person sends: the text, the files and whether the internet may be used. */
export interface Outgoing {
    text: string;
    files: FileCard[];
    skill?: { uid: string; title: string };
}

export interface MessagePage {
    messages: Message[];
    has_more: boolean;
    cursor: number;
}

export interface SharedProps {
    [key: string]: unknown;
    name: string;
    locale: string;
    status: string | null;
    user: { name: string; email: string; verified: boolean; is_operator?: true } | null;
    workspace?: { id: number; name: string; role: Role; all: { id: number; name: string; role: Role }[] };
    sidebar?: {
        chats: ChatItem[];
        folders: Folder[];
        month_cost_nano: number;
        month_limit_nano: number | null;
        unread: number;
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
    run_limit_nano: number;
    month_limit_nano: number;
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

declare module '@inertiajs/core' {
    export interface InertiaConfig {
        sharedPageProps: SharedProps;
        flashDataType: { toast?: string; invite_link?: string; reset_link?: string };
    }
}
