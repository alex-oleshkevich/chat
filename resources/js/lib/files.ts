import {
    AppWindowIcon,
    AudioLinesIcon,
    CodeIcon,
    FileIcon,
    FileTextIcon,
    FilmIcon,
    ImageIcon,
    PenToolIcon,
    Table2Icon,
    WorkflowIcon,
    type LucideIcon,
} from 'lucide-react';

import { t } from '@/lib/i18n';
import type { ArtifactKind, FileKind } from '@/types';

export const FILE_ICONS: Record<FileKind, LucideIcon> = {
    image: ImageIcon,
    video: FilmIcon,
    audio: AudioLinesIcon,
    pdf: FileTextIcon,
    sheet: Table2Icon,
    document: FileTextIcon,
    text: FileTextIcon,
    other: FileIcon,
};

export const ARTIFACT_ICONS: Record<ArtifactKind, LucideIcon> = {
    page: AppWindowIcon,
    document: FileTextIcon,
    sheet: Table2Icon,
    drawing: PenToolIcon,
    diagram: WorkflowIcon,
    code: CodeIcon,
};

export function artifactName(kind: ArtifactKind) {
    return {
        page: t('Page'),
        document: t('Document'),
        sheet: t('Spreadsheet'),
        drawing: t('Drawing'),
        diagram: t('Diagram'),
        code: t('Code'),
    }[kind];
}

export function size(bytes: number) {
    if (bytes < 1024 * 1024) {
        return t(':count KB', { count: Math.max(1, Math.round(bytes / 1024)) });
    }

    return t(':count MB', { count: (bytes / 1024 / 1024).toFixed(1) });
}
