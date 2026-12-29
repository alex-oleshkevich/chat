import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import {
    CheckIcon,
    ChevronLeftIcon,
    ChevronRightIcon,
    CopyIcon,
    FileDownIcon,
    FileTextIcon,
    GlobeIcon,
    LayersIcon,
    MousePointerClickIcon,
    PencilIcon,
    RefreshCwIcon,
    RepeatIcon,
    VideoIcon,
    Volume2Icon,
    type LucideIcon,
} from 'lucide-react-native';
import { memo, useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { AskCard } from '@/components/ask-card';
import { StepCards } from '@/components/cards';
import { Sound } from '@/components/cards/media';
import { DepthNote } from '@/components/depth';
import { Markdown } from '@/components/markdown';
import { Picture } from '@/components/picture';
import { Steps } from '@/components/steps';
import { attempt } from '@/components/toast';
import { Button, Card, IconButton, Row, Sheet, Txt } from '@/components/ui';
import { shareAnswer, shareFile } from '@/components/viewer';
import { dayTime } from '@/lib/cadence';
import { shortDate, t, tn } from '@/lib/i18n';
import { capital } from '@/lib/numbers';
import { player, useSounds } from '@/lib/player';
import { problemWords } from '@/lib/steps';
import { useColors } from '@/lib/theme';
import { go } from '@/lib/visit';
import type { Depth, FileCard, FormAnswer, Message } from '@/types';

interface MessageViewProps {
    chatUid: string;
    message: Message;
    thinking: boolean;
    busy: boolean;
    mine: boolean;
    speaks: boolean;
    /** The task that made this chat. */
    task: string | null;
    /** The person has just come here from the contents or the search. */
    found: boolean;
    onSource: (message: Message, number: number, sentence: string) => void;
    onPicture: (file: FileCard) => void;
    onOpenVersion: (id: number) => void;
    onEdit: (message: Message) => void;
    onRetry: (message: Message) => void;
    onRetryWith: (message: Message) => void;
}

export const MessageView = memo(function MessageView(props: MessageViewProps) {
    const { brandSoft } = useColors();

    return (
        <View style={props.found && [styles.found, { backgroundColor: brandSoft }]}>
            {props.message.role === 'assistant' ? (
                <Answer {...props} />
            ) : props.message.by_task ? (
                <TaskLine at={props.message.created_at} task={props.task} />
            ) : (
                <Question {...props} />
            )}
        </View>
    );
});

/** Stands instead of the words of the task, which are the same in every run. */
function TaskLine({ at, task }: { at: number; task: string | null }) {
    const colors = useColors();
    const router = useRouter();

    return (
        <Pressable
            accessibilityRole={task ? 'button' : undefined}
            disabled={!task}
            style={({ pressed }) => [styles.task, { opacity: pressed ? 0.6 : 1 }]}
            onPress={() => go(router, `/loops/${task}`, t('Task'))}
        >
            <RepeatIcon size={16} color={colors.muted} />
            <Txt size="small" tone="muted">
                {capital(dayTime(at))}
            </Txt>
            {task && <ChevronRightIcon size={16} color={colors.muted} />}
        </Pressable>
    );
}

function Question({ message, mine, busy, onEdit, onOpenVersion, onPicture }: MessageViewProps) {
    return (
        <View style={{ alignItems: mine ? 'flex-end' : 'flex-start', gap: 4 }}>
            {!mine && (
                <Txt size="tiny" tone="muted">
                    {`${message.author ?? '?'}, ${shortDate(message.created_at)}`}
                </Txt>
            )}
            <Asked
                text={message.content}
                files={message.files}
                answers={message.form?.answers}
                skill={message.skill}
                depth={message.depth}
                pointed={message.pointed?.name}
                onPicture={onPicture}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Versions message={message} busy={busy} onOpen={onOpenVersion} />
                {message.content !== '' && <Copy text={message.content} />}
                {mine && !message.form && (
                    <IconButton
                        small
                        icon={PencilIcon}
                        label={t('Edit')}
                        disabled={busy}
                        onPress={() => onEdit(message)}
                    />
                )}
            </View>
        </View>
    );
}

interface AskedProps {
    text: string;
    files: FileCard[];
    answers?: FormAnswer[];
    skill?: string | null;
    depth?: Depth;
    /** The part of an artifact the question is about. */
    pointed?: string;
    onPicture?: (file: FileCard) => void;
}

export function Asked({ text, files, answers, skill, depth, pointed, onPicture }: AskedProps) {
    const colors = useColors();
    const pictures = files.filter((file) => file.kind === 'image');

    return (
        <View style={{ alignItems: 'flex-end', gap: 6, maxWidth: '88%' }}>
            {skill && (
                <Txt size="small" tone="muted">
                    {skill}
                </Txt>
            )}
            <DepthNote depth={depth} />
            {pictures.length > 0 && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'flex-end' }}>
                    {pictures.map((file) => (
                        <Pressable
                            key={file.uid}
                            accessibilityRole="imagebutton"
                            accessibilityLabel={file.name}
                            onPress={() => onPicture?.(file)}
                        >
                            <Picture small uid={file.uid} contentFit="cover" style={styles.sent} />
                        </Pressable>
                    ))}
                </View>
            )}
            {files.map((file) => file.kind !== 'image' && <FileChip key={file.uid} name={file.name} />)}
            {pointed ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <MousePointerClickIcon size={14} color={colors.muted} />
                    <Txt size="small" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {pointed}
                    </Txt>
                </View>
            ) : null}
            {answers ? (
                <View style={[styles.bubble, { backgroundColor: colors.fill, gap: 6 }]}>
                    {answers.map(({ label, value }) => (
                        <View key={label}>
                            <Txt size="small" tone="muted">
                                {label}
                            </Txt>
                            <Txt>{value}</Txt>
                        </View>
                    ))}
                </View>
            ) : (
                text !== '' && (
                    <View style={[styles.bubble, { backgroundColor: colors.fill }]}>
                        <Txt selectable>{text}</Txt>
                    </View>
                )
            )}
        </View>
    );
}

export function FileChip({ name, end }: { name: string; end?: ReactNode }) {
    const colors = useColors();

    return (
        <View style={[styles.chip, { backgroundColor: colors.card, borderColor: colors.line }]}>
            <FileTextIcon size={16} color={colors.brand} />
            <Txt size="small" weight="medium" numberOfLines={1} style={{ flexShrink: 1 }}>
                {name}
            </Txt>
            {end}
        </View>
    );
}

function Answer({
    chatUid,
    message,
    thinking,
    busy,
    speaks,
    onSource,
    onPicture,
    onOpenVersion,
    onRetry,
    onRetryWith,
}: MessageViewProps) {
    const colors = useColors();
    const router = useRouter();
    const growing = message.status === 'streaming';
    const working = message.steps.some((step) => step.status === 'running' || step.status === 'asking');
    const problem = growing ? null : problemWords(message);
    const broken = message.status === 'failed' || message.status === 'interrupted';
    const latest = useRef({ message, onSource });
    useEffect(() => {
        latest.current = { message, onSource };
    });
    // One function for the whole life of the answer, or every block would be drawn again with every word.
    const [cite] = useState(() => (number: number, sentence: string) => {
        latest.current.onSource(latest.current.message, number, sentence);
    });
    const visit = (path: string, title: string) => router.push({ pathname: '/web', params: { path, title } });
    const artifacts = [...new Map(message.artifacts.map((link) => [link.uid, link])).values()];
    const onSite = message.screens.length > 0 || message.steps.some((step) => step.detail?.form);

    return (
        <View style={{ gap: 10 }}>
            <Steps steps={message.steps} growing={growing} />
            {message.content !== '' && (
                <Markdown
                    text={message.content}
                    growing={growing}
                    onCite={message.sources.length > 0 ? cite : undefined}
                />
            )}
            {message.files.map((file) =>
                file.kind === 'image' ? (
                    <Pressable
                        key={file.uid}
                        accessibilityRole="imagebutton"
                        accessibilityLabel={file.name}
                        onPress={() => onPicture(file)}
                    >
                        <Picture
                            uid={file.uid}
                            contentFit="cover"
                            style={[styles.made, { aspectRatio: (file.width ?? 1) / (file.height ?? 1) }]}
                        />
                    </Pressable>
                ) : file.kind === 'audio' ? (
                    <Sound key={file.uid} uid={file.uid} name={file.name} />
                ) : (
                    <Made
                        key={file.uid}
                        icon={file.kind === 'video' ? VideoIcon : FileTextIcon}
                        title={file.name}
                        onPress={() =>
                            file.kind === 'video'
                                ? visit(`/video/${file.uid}`, file.name)
                                : void attempt(shareFile(file))
                        }
                    />
                ),
            )}
            {(message.videos ?? []).map((video) => (
                <Made
                    key={video.id}
                    icon={VideoIcon}
                    title={video.failed ? t('The video did not work out') : t('The video is being made')}
                />
            ))}
            {artifacts.map((link) => (
                <Made
                    key={link.uid}
                    icon={LayersIcon}
                    title={link.title}
                    detail={link.number > 1 ? t('version :number', { number: link.number }) : undefined}
                    onPress={() => visit(`/a/${link.uid}`, link.title)}
                />
            ))}
            <StepCards steps={message.steps} messageId={message.id} />
            {!growing && onSite && (
                <Button
                    kind="plain"
                    small
                    style={{ alignSelf: 'flex-start' }}
                    onPress={() => visit(`/c/${chatUid}`, '')}
                >
                    {t('Continue on the site')}
                </Button>
            )}
            {growing &&
                message.steps.map(
                    (step) =>
                        step.status === 'asking' && (
                            <AskCard key={step.call_id} chatUid={chatUid} messageId={message.id} step={step} />
                        ),
                )}
            {growing && !working && (message.content === '' || thinking) && <Thinking deep={thinking} />}
            {problem && (
                <View
                    style={[
                        styles.problem,
                        { backgroundColor: message.status === 'failed' ? colors.badSoft : colors.fill },
                    ]}
                >
                    <Txt size="small" tone={message.status === 'failed' ? 'bad' : 'muted'}>
                        {problem}
                    </Txt>
                    {broken && (
                        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                            <Button small kind="plain" disabled={busy} onPress={() => onRetry(message)}>
                                {t('Try again')}
                            </Button>
                            <Button small kind="plain" disabled={busy} onPress={() => onRetryWith(message)}>
                                {t('Ask another model')}
                            </Button>
                        </View>
                    )}
                </View>
            )}
            {!growing && (
                <View style={styles.foot}>
                    <Txt size="tiny" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {message.stands_in_for && message.status !== 'failed'
                            ? t(':model answered, :other was silent', {
                                  model: message.model_name ?? '',
                                  other: message.stands_in_for,
                              })
                            : message.model_name}
                    </Txt>
                    {message.sources.length > 0 && (
                        <Pressable
                            accessibilityRole="button"
                            hitSlop={8}
                            style={styles.sources}
                            onPress={() => onSource(message, message.sources[0].number, '')}
                        >
                            <GlobeIcon size={13} color={colors.muted} />
                            <Txt size="tiny" tone="muted">
                                {tn(message.sources.length, ':count source', ':count sources')}
                            </Txt>
                        </Pressable>
                    )}
                    <View style={{ flex: 1 }} />
                    <Versions message={message} busy={busy} onOpen={onOpenVersion} />
                    {message.content !== '' && <Copy text={message.content} />}
                    {message.content !== '' && speaks && (
                        <Aloud path={`/chats/${chatUid}/messages/${message.id}/voice`} />
                    )}
                    {message.content !== '' && <Save chatUid={chatUid} id={message.id} />}
                    {!broken && (
                        <IconButton
                            small
                            icon={RefreshCwIcon}
                            label={t('Another answer')}
                            disabled={busy}
                            onPress={() => onRetryWith(message)}
                        />
                    )}
                </View>
            )}
            {message.summary && <Summary text={message.summary} />}
        </View>
    );
}

/** What the model knows of a chat that it no longer reads whole. */
function Summary({ text }: { text: string }) {
    const colors = useColors();
    const [open, setOpen] = useState(false);

    return (
        <View style={{ paddingTop: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }}>
            <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: open }}
                style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7 }}
                onPress={() => setOpen(!open)}
            >
                <ChevronRightIcon size={15} color={colors.muted} style={open && { transform: [{ rotate: '90deg' }] }} />
                <Txt size="small" tone="muted" style={{ flex: 1 }}>
                    {t('This chat is long, so the model goes on with a summary of what is above')}
                </Txt>
            </Pressable>
            {open && <Markdown text={text} />}
        </View>
    );
}

const FORMATS = { pdf: 'PDF', docx: 'Word', md: 'Markdown' };

function Save({ chatUid, id }: { chatUid: string; id: number }) {
    const [open, setOpen] = useState(false);
    const [busy, setBusy] = useState(false);

    async function save(format: string) {
        setOpen(false);
        setBusy(true);
        await attempt(shareAnswer(chatUid, id, format));
        setBusy(false);
    }

    return (
        <>
            <IconButton
                small
                icon={FileDownIcon}
                busy={busy}
                label={t('Save as a file')}
                onPress={() => setOpen(true)}
            />
            <Sheet open={open} title={t('Save as a file')} onClose={() => setOpen(false)}>
                <Card>
                    {Object.entries(FORMATS).map(([format, name]) => (
                        <Row key={format} icon={FileTextIcon} title={name} onPress={() => void save(format)} />
                    ))}
                </Card>
            </Sheet>
        </>
    );
}

interface MadeProps {
    icon: LucideIcon;
    title: string;
    detail?: string;
    onPress?: () => void;
}

function Made({ icon: Icon, title, detail, onPress }: MadeProps) {
    const colors = useColors();

    return (
        <Pressable
            accessibilityRole={onPress ? 'button' : 'none'}
            disabled={!onPress}
            style={[styles.card, { backgroundColor: colors.card, borderColor: colors.line }]}
            onPress={onPress}
        >
            <View style={[styles.cardIcon, { backgroundColor: colors.brandSoft }]}>
                <Icon size={20} color={colors.brand} />
            </View>
            <View style={{ flex: 1 }}>
                <Txt weight="medium" numberOfLines={1}>
                    {title}
                </Txt>
                {detail && (
                    <Txt size="small" tone="muted" numberOfLines={1}>
                        {detail}
                    </Txt>
                )}
            </View>
        </Pressable>
    );
}

export function Thinking({ deep = false }: { deep?: boolean }) {
    return (
        <View
            accessibilityLabel={t('The answer is coming')}
            style={{ height: 32, flexDirection: 'row', alignItems: 'center', gap: 10 }}
        >
            <ActivityIndicator size="small" color={useColors().muted} />
            {deep && <Txt tone="muted">{t('Thinking it over')}</Txt>}
        </View>
    );
}

interface VersionsProps {
    message: Message;
    busy: boolean;
    onOpen: (id: number) => void;
}

function Versions({ message: { versions, id }, busy, onOpen }: VersionsProps) {
    if (versions.length < 2) {
        return null;
    }
    const index = versions.indexOf(id);

    return (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <IconButton
                small
                icon={ChevronLeftIcon}
                label={t('Previous version')}
                disabled={busy || index === 0}
                onPress={() => onOpen(versions[index - 1])}
            />
            <Txt size="tiny" tone="muted">
                {t(':number of :total', { number: index + 1, total: versions.length })}
            </Txt>
            <IconButton
                small
                icon={ChevronRightIcon}
                label={t('Next version')}
                disabled={busy || index === versions.length - 1}
                onPress={() => onOpen(versions[index + 1])}
            />
        </View>
    );
}

function Copy({ text }: { text: string }) {
    const [copied, setCopied] = useState(false);

    async function copy() {
        await Clipboard.setStringAsync(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    }

    return (
        <IconButton
            small
            icon={copied ? CheckIcon : CopyIcon}
            label={copied ? t('Copied') : t('Copy')}
            onPress={() => void copy()}
        />
    );
}

function Aloud({ path }: { path: string }) {
    const sounds = useSounds(path);

    return (
        <IconButton
            small
            icon={Volume2Icon}
            tone={sounds ? 'brand' : 'muted'}
            label={t('Read aloud')}
            accessibilityState={{ selected: sounds }}
            onPress={() => (sounds ? player.close() : void player.open(path))}
        />
    );
}

const styles = StyleSheet.create({
    task: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'flex-start' },
    found: { margin: -10, padding: 10, borderRadius: 20 },
    bubble: { borderRadius: 20, borderBottomRightRadius: 6, paddingHorizontal: 16, paddingVertical: 10 },
    chip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        maxWidth: 280,
        minHeight: 38,
        paddingHorizontal: 12,
        borderRadius: 14,
        borderWidth: StyleSheet.hairlineWidth,
    },
    sent: { width: 120, height: 120, borderRadius: 16 },
    made: { width: '100%', maxWidth: 420, borderRadius: 18 },
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        maxWidth: 440,
        borderRadius: 18,
        borderWidth: StyleSheet.hairlineWidth,
    },
    cardIcon: { width: 40, height: 40, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
    problem: { borderRadius: 16, padding: 14, gap: 10, alignItems: 'flex-start' },
    foot: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
    sources: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 4 },
});
