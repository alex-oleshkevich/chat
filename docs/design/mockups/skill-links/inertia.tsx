// Подмена Inertia для мокапа: страницы продукта рисуются без сервера.
import { useState, type AnchorHTMLAttributes, type ReactNode } from 'react';

type Page = { url: string; component: string; props: Record<string, unknown>; flash: Record<string, unknown> };
let page: Page = { url: '/', component: '', props: {}, flash: {} };
export const setPage = (next: Partial<Page>) => (page = { ...page, ...next });
export const usePage = () => page;
export const usePoll = () => ({ start() {}, stop() {} });
export const Head = () => null;
const nothing = () => () => undefined;
export const router = new Proxy({}, { get: () => nothing });
export function Link({ prefetch: _, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { prefetch?: unknown }) {
    return <a {...rest} />;
}
export function Form({ children }: { children: ReactNode | ((state: object) => ReactNode) }) {
    return <form>{typeof children === 'function' ? children({ errors: {}, processing: false }) : children}</form>;
}
export function useForm<T extends object>(data: T) {
    const [value] = useState(data);
    return { data: value, setData() {}, errors: {}, processing: false };
}
