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
    sidebar?: { chats: ChatItem[]; folders: Folder[]; month_cost_nano: number; month_limit_nano: number | null };
}

declare module '@inertiajs/core' {
    export interface InertiaConfig {
        sharedPageProps: SharedProps;
        flashDataType: { toast?: string; invite_link?: string; reset_link?: string };
    }
}
