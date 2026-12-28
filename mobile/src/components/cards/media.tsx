import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { PauseIcon, PlayIcon, ScissorsIcon, ShareIcon } from 'lucide-react-native';
import { useState, type ComponentType } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { WebView } from 'react-native-webview';

import type { Cards } from '@/components/cards/types';
import { Picture } from '@/components/picture';
import { attempt } from '@/components/toast';
import { IconButton, Txt } from '@/components/ui';
import { shareFile } from '@/components/viewer';
import { API, bearer, SITE } from '@/lib/api';
import { copyAt } from '@/lib/copies';
import { t } from '@/lib/i18n';
import { clockText, num } from '@/lib/numbers';
import { useColors } from '@/lib/theme';
import { hush } from '@/lib/voice';

import { Head, Num, Shell, Slide } from './parts';

const Page = WebView as unknown as ComponentType<Record<string, unknown>>;

/** The player asks which page it stands on, so it gets one with the address of the site. */
const playerOf = (id: string, from: number) => `<!doctype html>
<meta name="viewport" content="width=device-width">
<meta name="referrer" content="strict-origin-when-cross-origin">
<style>html,body,iframe{margin:0;width:100%;height:100%;border:0;background:#000}</style>
<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1&playsinline=1&rel=0&start=${Math.floor(from)}"
 allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe>`;

export function Video({ id, title, author, chapters }: Cards['video']) {
    const colors = useColors();
    const [from, setFrom] = useState<number>();

    return (
        <Shell>
            <View style={{ aspectRatio: 16 / 9, backgroundColor: '#000' }}>
                {from === undefined ? (
                    <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('Play :title', { title })}
                        style={[StyleSheet.absoluteFill, styles.center]}
                        onPress={() => {
                            hush();
                            setFrom(0);
                        }}
                    >
                        <Image
                            source={{ uri: `${SITE}/cards/video/${id}` }}
                            contentFit="cover"
                            style={StyleSheet.absoluteFill}
                        />
                        <View style={[styles.play, styles.center]}>
                            <PlayIcon size={26} color="#18181c" fill="#18181c" />
                        </View>
                    </Pressable>
                ) : (
                    <Page
                        key={from}
                        source={{ html: playerOf(id, from), baseUrl: SITE }}
                        allowsInlineMediaPlayback
                        allowsFullscreenVideo
                        mediaPlaybackRequiresUserAction={false}
                        scrollEnabled={false}
                        setSupportMultipleWindows={false}
                        style={{ flex: 1, backgroundColor: '#000' }}
                    />
                )}
            </View>
            <Head title={title} note={author} />
            {chapters.length > 0 && (
                <ScrollView
                    nestedScrollEnabled
                    accessibilityLabel={t('Chapters')}
                    style={{ maxHeight: 230 }}
                    contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 8 }}
                >
                    {chapters.map((chapter, index) => (
                        <Pressable
                            key={index}
                            accessibilityRole="button"
                            accessibilityState={{ selected: from === chapter.at }}
                            style={[styles.chapter, from === chapter.at && { backgroundColor: colors.fill }]}
                            onPress={() => setFrom(chapter.at)}
                        >
                            <Num size="small" tone="brand" style={{ minWidth: 48 }}>
                                {clockText(chapter.at)}
                            </Num>
                            <Txt size="small" style={{ flex: 1 }}>
                                {chapter.title}
                            </Txt>
                        </Pressable>
                    ))}
                </ScrollView>
            )}
        </Shell>
    );
}

export function BeforeAfter({ title, before, after }: Cards['before_after']) {
    const [share, setShare] = useState(50);
    const [width, setWidth] = useState(0);
    const [shape, setShape] = useState(4 / 3);
    const picture = (address: string, style: object, onLoad?: (width: number, height: number) => void) => {
        const looks = {
            contentFit: 'cover' as const,
            style: [StyleSheet.absoluteFill, style],
            onLoad: ({ source }: { source: { width: number; height: number } }) =>
                onLoad?.(source.width, source.height),
        };

        return /^(\/|https?:|data:)/.test(address) ? (
            <Image {...looks} source={{ uri: address.startsWith('/') ? SITE + address : address }} />
        ) : (
            <Picture {...looks} small uid={address} />
        );
    };
    const point = (x: number) => setShare(Math.max(0, Math.min(100, (x / (width || 1)) * 100)));

    return (
        <Shell>
            <View
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={t('How much of the first picture is seen')}
                accessibilityValue={{ text: `${num(share, 0)}%` }}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={({ nativeEvent }) =>
                    setShare(Math.max(0, Math.min(100, share + (nativeEvent.actionName === 'increment' ? 10 : -10))))
                }
                style={{ width: '100%', aspectRatio: Math.max(0.7, shape), overflow: 'hidden' }}
                onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
                onStartShouldSetResponder={() => true}
                onMoveShouldSetResponder={() => true}
                onResponderTerminationRequest={() => false}
                onResponderGrant={({ nativeEvent }) => point(nativeEvent.locationX)}
                onResponderMove={({ nativeEvent }) => point(nativeEvent.locationX)}
            >
                <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                    {picture(after, {}, (wide, high) => high > 0 && setShape(wide / high))}
                    <View style={[styles.first, { width: `${share}%` }]}>
                        <View style={{ width, height: '100%' }}>{picture(before, {})}</View>
                    </View>
                    <View style={[styles.edge, { left: `${share}%` }]}>
                        <View style={[styles.grip, styles.center]}>
                            <Txt weight="bold" style={{ color: '#18181c' }}>
                                ‹ ›
                            </Txt>
                        </View>
                    </View>
                    {share > 18 && (
                        <Txt size="small" weight="medium" style={[styles.name, { left: 12 }]}>
                            {t('Before')}
                        </Txt>
                    )}
                    {share < 82 && (
                        <Txt size="small" weight="medium" style={[styles.name, { right: 12 }]}>
                            {t('After')}
                        </Txt>
                    )}
                </View>
            </View>
            <Head title={title} />
        </Shell>
    );
}

const SPEEDS = [1, 1.25, 1.5, 2];

/** Sound of an answer. It is taken whole, because the token would run out in the middle of a long one. */
export function Sound({ uid, name }: { uid: string; name: string }) {
    const colors = useColors();
    const router = useRouter();
    const player = useAudioPlayer(null, { updateInterval: 250 });
    const { playing, currentTime, duration, isLoaded } = useAudioPlayerStatus(player);
    const [loading, setLoading] = useState(false);
    const [speed, setSpeed] = useState(1);
    const Icon = playing ? PauseIcon : PlayIcon;

    async function load() {
        const ending = /\.\w+$/.exec(name)?.[0] ?? '.mp3';
        const copy = copyAt(uid, `sound${ending}`);
        if (!copy.exists) {
            await File.downloadFileAsync(`${API}/files/${uid}`, copy, { headers: await bearer(), idempotent: true });
        }
        player.replace({ uri: copy.uri });
    }

    async function press() {
        if (playing) {
            return player.pause();
        }
        hush();
        if (!isLoaded) {
            setLoading(true);
            const loaded = await attempt(load());
            setLoading(false);
            if (!loaded) {
                return;
            }
            player.setPlaybackRate(speed);
        } else if (currentTime >= duration - 0.2) {
            await player.seekTo(0);
        }
        player.play();
    }

    function faster() {
        const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
        setSpeed(next);
        player.setPlaybackRate(next);
    }

    return (
        <Shell style={{ padding: 14, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <IconButton
                    icon={Icon}
                    tone="onPrimary"
                    busy={loading}
                    label={playing ? t('Pause') : t('Play')}
                    style={{ backgroundColor: colors.primary }}
                    onPress={() => void press()}
                />
                <Txt weight="medium" numberOfLines={1} style={{ flex: 1 }}>
                    {name.replace(/\.\w+$/, '')}
                </Txt>
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('Speed :speed', { speed: num(speed, 2) })}
                    hitSlop={8}
                    onPress={faster}
                >
                    <Num size="small" weight="medium" tone="muted">{`${num(speed, 2)}×`}</Num>
                </Pressable>
                <IconButton
                    small
                    icon={ScissorsIcon}
                    label={t('Cut or join')}
                    onPress={() => router.push({ pathname: '/web', params: { path: `/sound/${uid}`, title: name } })}
                />
                <IconButton
                    small
                    icon={ShareIcon}
                    label={t('Share')}
                    onPress={() => void attempt(shareFile({ uid, name }))}
                />
            </View>
            {isLoaded && duration > 0 && (
                <Slide
                    label={clockText(Math.floor(currentTime))}
                    shown={clockText(duration)}
                    value={Math.min(currentTime, duration)}
                    min={0}
                    max={duration}
                    step={0.1}
                    onChange={(at) => void player.seekTo(at)}
                />
            )}
        </Shell>
    );
}

const styles = StyleSheet.create({
    center: { alignItems: 'center', justifyContent: 'center' },
    play: { width: 60, height: 60, borderRadius: 30, paddingLeft: 3, backgroundColor: '#fff' },
    chapter: {
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 10,
        borderRadius: 10,
    },
    first: { position: 'absolute', top: 0, bottom: 0, left: 0, overflow: 'hidden' },
    edge: { position: 'absolute', top: 0, bottom: 0, width: 2, marginLeft: -1, backgroundColor: '#fff' },
    grip: {
        position: 'absolute',
        top: '50%',
        left: -19,
        width: 40,
        height: 40,
        marginTop: -20,
        borderRadius: 20,
        backgroundColor: '#fff',
    },
    name: {
        position: 'absolute',
        bottom: 12,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 9,
        overflow: 'hidden',
        color: '#fff',
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
    },
});
