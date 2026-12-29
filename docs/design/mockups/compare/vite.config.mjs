// Собирает мокап из настоящих компонентов resources/js. Продукт его не видит.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite-plus';

const path = (to) => fileURLToPath(new URL(to, import.meta.url));

export default defineConfig({
    root: path('./'),
    publicDir: path('../../../../public'),
    cacheDir: path('../../../../node_modules/.vite-compare'),
    resolve: { alias: { '@': path('../../../../resources/js') } },
    plugins: [react(), tailwindcss()],
    server: { host: '127.0.0.1', port: 5199, strictPort: true, fs: { allow: [path('../../../../')] } },
});
