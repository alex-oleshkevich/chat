import {
    BotIcon,
    CalendarIcon,
    CodeIcon,
    CreditCardIcon,
    FolderIcon,
    ListChecksIcon,
    MailIcon,
    MessageCircleIcon,
    MicIcon,
    NotebookTextIcon,
    PaletteIcon,
    PlaneIcon,
    ServerIcon,
    StoreIcon,
    TableIcon,
    TextCursorInputIcon,
    UsersIcon,
    type LucideIcon,
} from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
    notes: NotebookTextIcon,
    tasks: ListChecksIcon,
    table: TableIcon,
    calendar: CalendarIcon,
    voice: MicIcon,
    files: FolderIcon,
    design: PaletteIcon,
    money: CreditCardIcon,
    shop: StoreIcon,
    chat: MessageCircleIcon,
    people: UsersIcon,
    mail: MailIcon,
    form: TextCursorInputIcon,
    robot: BotIcon,
    travel: PlaneIcon,
    code: CodeIcon,
};

export function serviceIcon(name: string): LucideIcon {
    return ICONS[name] ?? ServerIcon;
}
