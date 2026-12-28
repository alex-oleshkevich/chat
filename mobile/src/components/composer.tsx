import { getDocumentAsync } from 'expo-document-picker';
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync } from 'expo-image-picker';
import {
    ArrowUpIcon,
    AudioLinesIcon,
    CameraIcon,
    CheckIcon,
    ChevronRightIcon,
    FileTextIcon,
    GlobeIcon,
    ImageIcon,
    MicIcon,
    PlusIcon,
    SparklesIcon,
    SquareIcon,
    XIcon,
} from 'lucide-react-native';
import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';

import { DepthChip, DepthRows, depthsOf } from '@/components/depth';
import { FileChip } from '@/components/message';
import { ModelList } from '@/components/model-list';
import { Picture } from '@/components/picture';
import { attempt, toast } from '@/components/toast';
import { Card, IconButton, Line, Row, Sheet, Toggle, Txt } from '@/components/ui';
import { reason, upload, type Picked } from '@/lib/api';
import { drafts } from '@/lib/drafts';
import { t } from '@/lib/i18n';
import type { Me } from '@/lib/session';
import { float, FONTS, useColors } from '@/lib/theme';
import { dictate, type Dictation } from '@/lib/voice';
import type { Depth, FileCard, Message, Model, Outgoing } from '@/types';

const MAX_FILES = 20;

interface Attached {
    key: string;
    name: string;
    card?: FileCard;
}

export interface ComposerHandle {
    /** Begins the question for the person. */
    begin: (text: string) => void;
    pickFiles: () => void;
    /** Gives a question back to be changed. */
    put: (question: Outgoing) => void;
}

interface ComposerProps {
    ref?: Ref<ComposerHandle>;
    me: Me;
    draftKey: string;
    model: Model | undefined;
    onModel: (id: number) => void;
    web: boolean;
    onWeb: (web: boolean) => void;
    answering?: boolean;
    files?: FileCard[];
    /** How the last question of the chat was asked. */
    depth?: Depth;
    editing?: Message;
    onEditEnd?: () => void;
    onAsk: (question: Outgoing) => Promise<boolean>;
    onStop?: () => void;
    onTalk: () => void;
}

export function Composer(props: ComposerProps) {
    const { me, draftKey, model, web, answering = false, editing, onEditEnd, onAsk, onStop, onTalk } = props;
    const colors = useColors();
    const input = useRef<TextInputInstance>(null);
    const [text, setText] = useState(drafts.get(draftKey) ?? '');
    // The words that a dictation is added to when it is ready.
    const typed = useRef(text);
    const place = useRef(draftKey);
    const [files, setFiles] = useState<Attached[]>(
        (props.files ?? []).map((card) => ({ key: card.uid, name: card.name, card })),
    );
    const [wanted, setDepth] = useState<Depth>(props.depth ?? 'usual');
    const depths = depthsOf(me, model);
    const depth = depths.includes(wanted) ? wanted : 'usual';
    const searches = web || depth === 'research';
    const [adding, setAdding] = useState(false);
    const [choosing, setChoosing] = useState(false);
    const [sending, setSending] = useState(false);
    const [dictation, setDictation] = useState<Dictation | 'busy'>();
    const dictating = useRef<Dictation>(undefined);

    useEffect(() => {
        if (editing) {
            typed.current = editing.content;
            setText(editing.content);
            setDepth(editing.depth);
            input.current?.focus();
        }
    }, [editing]);
    useEffect(() => () => dictating.current?.drop(), []);

    const isEditing = editing !== undefined;
    useEffect(() => {
        if (place.current !== draftKey) {
            drafts.move(place.current, draftKey);
            place.current = draftKey;
        }
        if (isEditing) {
            return;
        }
        const show = (words: string) => {
            typed.current = words;
            setText(words);
        };

        return drafts.open(draftKey, show);
    }, [draftKey, isEditing]);

    const uploading = files.some((file) => !file.card);
    const ready = (text.trim() !== '' || files.length > 0) && !uploading && !sending;
    const change = (next: string) => {
        typed.current = next;
        setText(next);
        if (!editing) {
            drafts.set(draftKey, next);
        }
    };

    useImperativeHandle(props.ref, () => ({
        begin: (next) => {
            change(next);
            input.current?.focus();
        },
        pickFiles: () => void attempt(documents()),
        put: (question) => {
            change([question.text, text.trim()].filter(Boolean).join('\n\n'));
            setFiles((known) => [
                ...known,
                ...question.files.map((card) => ({ key: card.uid, name: card.name, card })),
            ]);
            setDepth(question.depth ?? 'usual');
            input.current?.focus();
        },
    }));

    async function add(picked: Picked[]) {
        setAdding(false);
        const room = picked.slice(0, MAX_FILES - files.length);
        const entries = room.map((file) => ({ file, key: `${file.uri}-${Date.now()}` }));
        setFiles((known) => [...known, ...entries.map(({ file, key }) => ({ key, name: file.name }))]);
        await Promise.all(
            entries.map(async ({ file, key }) => {
                try {
                    const card = await upload(file, true);
                    setFiles((known) => known.map((one) => (one.key === key ? { ...one, card } : one)));
                } catch (error) {
                    toast(reason(error));
                    setFiles((known) => known.filter((one) => one.key !== key));
                }
            }),
        );
    }

    async function pictures(camera: boolean) {
        if (camera && !(await requestCameraPermissionsAsync()).granted) {
            return toast(t('Allow the camera for this app in the settings of the phone.'));
        }
        const picked = camera
            ? await launchCameraAsync({ quality: 0.9 })
            : await launchImageLibraryAsync({ quality: 0.9, allowsMultipleSelection: true, selectionLimit: MAX_FILES });
        await add(
            (picked.assets ?? []).map(({ uri, fileName, mimeType, fileSize }) => ({
                uri,
                name: fileName ?? '',
                mime: mimeType ?? 'image/jpeg',
                size: fileSize,
            })),
        );
    }

    async function documents() {
        const picked = await getDocumentAsync({ multiple: true, copyToCacheDirectory: true });
        await add(
            (picked.assets ?? []).map(({ uri, name, mimeType, size }) => ({
                uri,
                name,
                mime: mimeType ?? 'application/octet-stream',
                size,
            })),
        );
    }

    async function ask() {
        const question = { text: text.trim(), files: files.flatMap(({ card }) => card ?? []), depth };
        const before = files;
        setSending(true);
        change('');
        setFiles([]);
        // A research takes a lot, so each one is asked for anew.
        if (depth === 'research') {
            setDepth('usual');
        }
        const accepted = await onAsk(question);
        setSending(false);
        if (accepted) {
            onEditEnd?.();
        } else {
            change(question.text);
            setFiles(before);
            setDepth(depth);
        }
    }

    async function dictateOrFinish() {
        if (dictation && dictation !== 'busy') {
            setDictation('busy');
            dictating.current = undefined;
            try {
                const words = await dictation.finish();
                if (words) {
                    change([typed.current.trim(), words].filter(Boolean).join(' '));
                } else {
                    toast(t('Nothing was heard.'));
                }
            } catch (error) {
                toast(reason(error));
            }

            return setDictation(undefined);
        }
        setDictation('busy');
        try {
            dictating.current = await dictate(() => toast(t('The recording is long enough. Finish it.')));
            setDictation(dictating.current);
        } catch (error) {
            toast(reason(error));
            setDictation(undefined);
        }
    }

    const listening = dictation !== undefined && dictation !== 'busy';

    return (
        <View style={{ gap: 8 }}>
            {editing && (
                <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 14 }}>
                    <Txt size="small" tone="muted" style={{ flex: 1 }}>
                        {t('Edit the question')}
                    </Txt>
                    <IconButton
                        small
                        icon={XIcon}
                        label={t('Cancel')}
                        onPress={() => {
                            onEditEnd?.();
                            typed.current = drafts.get(draftKey) ?? '';
                            setText(typed.current);
                        }}
                    />
                </View>
            )}
            {files.length > 0 && (
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, padding: 2 }}
                >
                    {files.map(({ key, name, card }) => (
                        <FileChip
                            key={key}
                            name={name || t('Picture')}
                            end={
                                <>
                                    {card?.kind === 'image' && <Picture small uid={card.uid} style={styles.thumb} />}
                                    {card ? (
                                        <IconButton
                                            small
                                            icon={XIcon}
                                            label={t('Remove')}
                                            onPress={() => setFiles((known) => known.filter((one) => one.key !== key))}
                                        />
                                    ) : (
                                        <ActivityIndicator size="small" color={colors.muted} />
                                    )}
                                </>
                            }
                        />
                    ))}
                </ScrollView>
            )}
            <DepthChip depth={depth} onDrop={() => setDepth('usual')} />
            <View style={[styles.bar, float, { backgroundColor: colors.card }]}>
                <IconButton icon={PlusIcon} label={t('Add')} onPress={() => setAdding(true)} />
                <TextInput
                    ref={input}
                    multiline
                    value={text}
                    accessibilityLabel={t('Message')}
                    placeholder={listening ? t('Listening') : t('Ask or set a task')}
                    placeholderTextColor={colors.muted}
                    selectionColor={colors.brand}
                    style={[styles.input, { color: colors.text }]}
                    onChangeText={change}
                />
                {me.voice.hears && (
                    <IconButton
                        icon={listening ? CheckIcon : MicIcon}
                        tone={listening ? 'brand' : 'text'}
                        busy={dictation === 'busy'}
                        label={listening ? t('Finish and write it down') : t('Say it by voice')}
                        onPress={() => void dictateOrFinish()}
                    />
                )}
                {answering && !ready && !sending ? (
                    <IconButton
                        icon={SquareIcon}
                        tone="onPrimary"
                        label={t('Stop')}
                        style={{ backgroundColor: colors.primary }}
                        onPress={onStop}
                    />
                ) : text.trim() === '' && files.length === 0 && me.voice.hears && me.voice.speaks ? (
                    <IconButton
                        icon={AudioLinesIcon}
                        tone="onBrand"
                        label={t('Conversation by voice')}
                        style={{ backgroundColor: colors.brand }}
                        onPress={onTalk}
                    />
                ) : (
                    <IconButton
                        icon={ArrowUpIcon}
                        tone="onBrand"
                        label={t('Send')}
                        busy={sending}
                        disabled={!ready}
                        style={{ backgroundColor: colors.brand }}
                        onPress={() => void ask()}
                    />
                )}
            </View>
            <Sheet open={adding} title={t('Add')} onClose={() => setAdding(false)}>
                <Card>
                    <Row icon={CameraIcon} title={t('Camera')} onPress={() => void attempt(pictures(true))} />
                    <Line inset={48} />
                    <Row icon={ImageIcon} title={t('Pictures')} onPress={() => void attempt(pictures(false))} />
                    <Line inset={48} />
                    <Row icon={FileTextIcon} title={t('Files')} onPress={() => void attempt(documents())} />
                </Card>
                <Card>
                    <Row
                        icon={GlobeIcon}
                        title={t('Search the internet')}
                        accessibilityRole="none"
                        disabled={depth === 'research'}
                        onPress={() => props.onWeb(!web)}
                        end={
                            <Toggle
                                value={searches}
                                disabled={depth === 'research'}
                                label={t('Search the internet')}
                                onChange={props.onWeb}
                            />
                        }
                    />
                    <Line inset={48} />
                    <Row
                        icon={SparklesIcon}
                        title={t('Model')}
                        detail={model?.name}
                        end={<ChevronRightIcon size={18} color={colors.muted} />}
                        onPress={() => {
                            setAdding(false);
                            setChoosing(true);
                        }}
                    />
                </Card>
                <DepthRows
                    depths={depths}
                    value={depth}
                    onChange={(next) => {
                        setDepth(next);
                        setAdding(false);
                    }}
                />
            </Sheet>
            {choosing && (
                <ModelList
                    withMedia
                    title={t('Model')}
                    models={me.models}
                    value={model?.id}
                    onChoose={props.onModel}
                    onClose={() => setChoosing(false)}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    bar: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, padding: 5, borderRadius: 27 },
    input: {
        flex: 1,
        minHeight: 44,
        maxHeight: 180,
        paddingVertical: 10,
        fontFamily: FONTS.normal,
        fontSize: 16,
        lineHeight: 22,
    },
    thumb: { width: 26, height: 26, borderRadius: 7 },
});
