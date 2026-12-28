#!/usr/bin/env bash
# Рисует экраны навыка по ссылке на настоящих компонентах продукта.
# docs/design/mockups/skill-links/build.sh <временная папка>   (нужен node_modules с playwright: свой или NODE_MODULES=...)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/../../../.." && pwd)
out=$1
modules=${NODE_MODULES:-$root/node_modules}
mkdir -p "$out/resources"
cp -r "$root/resources/js" "$root/resources/css" "$out/resources/"
cp -r "$root/lang" "$root/public" "$root/package.json" "$out/"
mkdir -p "$out/resources/mock"
cp "$here"/*.tsx "$out/resources/mock/"
[ -f "$here/shots/picture.png" ] && cp "$here/shots/picture.png" "$out/public/card.png"
ln -sfn "$modules" "$out/node_modules"
# Новая кнопка на странице умения: в продукте её ещё нет.
python3 - "$out/resources/js/pages/Skills/Edit.tsx" <<'P'
import sys
path = sys.argv[1]
text = open(path).read()
place = "                    <>\n                        <Button\n                            variant=\"outline\"\n                            size=\"sm\"\n                            nativeButton={false}\n                            render={<Link href={`/loops/new"
assert text.count(place) == 1
text = text.replace(place, place.replace("<>\n", "<>\n                        <Button variant=\"outline\" size=\"sm\">\n                            <Share2Icon />\n                            Поделиться\n                        </Button>\n", 1))
text = text.replace("RepeatIcon, Trash2Icon", "RepeatIcon, Share2Icon, Trash2Icon")
open(path, "w").write(text)
P
cat > "$out/index.html" <<'H'
<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body><div id="app"></div><script type="module" src="/resources/mock/main.tsx"></script></body></html>
H
cat > "$out/vite.config.mjs" <<'V'
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
const at = (path) => fileURLToPath(new URL(path, import.meta.url));
export default {
    cacheDir: at('./.cache'),
    plugins: [react(), tailwindcss()],
    resolve: { alias: { '@inertiajs/react': at('./resources/mock/inertia.tsx'), '@': at('./resources/js') } },
    worker: { format: 'es' },
    build: { outDir: at('./dist'), minify: false },
};
V
cp "$here/shoot.mjs" "$out/shoot.mjs"
cd "$out"
node_modules/.bin/vp build
node shoot.mjs "$here/shots"
