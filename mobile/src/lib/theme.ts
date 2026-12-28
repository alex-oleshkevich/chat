import { useColorScheme, useWindowDimensions } from 'react-native';

const light = {
    canvas: '#f3f3f5',
    background: '#ffffff',
    card: '#ffffff',
    text: '#18181c',
    muted: '#5f5f6a',
    fill: '#e9e9ed',
    line: '#e8e8ec',
    /** Edges of fields and the pale part of a bar. */
    edge: '#dcdce2',
    primary: '#18181c',
    onPrimary: '#ffffff',
    brand: '#2b59f5',
    onBrand: '#ffffff',
    brandSoft: '#eaf0ff',
    brandMid: '#b9cafd',
    mark: '#d9e4ff',
    bad: '#c9302c',
    badSoft: '#fdeeed',
    attn: '#b34700',
    attnSoft: '#fff0e2',
    good: '#0b7a4b',
    goodSoft: '#e3f5ec',
    shade: 'rgba(20, 20, 30, 0.32)',
};

export type Colors = typeof light;

const dark: Colors = {
    canvas: '#0c0c0e',
    background: '#141416',
    card: '#1b1b1e',
    text: '#ececef',
    muted: '#a0a0ab',
    fill: '#26262b',
    line: '#29292e',
    edge: '#3a3a41',
    primary: '#f2f2f4',
    onPrimary: '#141416',
    brand: '#86a5ff',
    onBrand: '#0d1330',
    brandSoft: '#1e2847',
    brandMid: '#3b4f91',
    mark: '#2c3c70',
    bad: '#ff918a',
    badSoft: '#3b1f1e',
    attn: '#ffb27a',
    attnSoft: '#3a2716',
    good: '#5fd3a0',
    goodSoft: '#15332a',
    shade: 'rgba(0, 0, 0, 0.6)',
};

export const useColors = (): Colors => (useColorScheme() === 'dark' ? dark : light);

const SERIES = {
    light: ['#2b59f5', '#eb6834', '#1baa7a', '#eda100', '#8a5cf0', '#e87ba4'],
    dark: ['#5b84ff', '#e76624', '#12a06f', '#d28e05', '#9887ef', '#e24d8b'],
};

/** The colors of the lines and parts of a chart. */
export const useSeries = () => SERIES[useColorScheme() === 'dark' ? 'dark' : 'light'];

const WIDE = 840;

/** A tablet on its side has room for the list and the chat together. */
export const useWide = () => useWindowDimensions().width >= WIDE;

export const FONTS = {
    normal: 'Geist_400Regular',
    medium: 'Geist_500Medium',
    bold: 'Geist_600SemiBold',
    mono: 'JetBrainsMono_400Regular',
} as const;

export const float = {
    boxShadow: '0 1px 2px rgba(20, 20, 30, 0.05), 0 10px 28px -8px rgba(20, 20, 30, 0.2)',
} as const;
