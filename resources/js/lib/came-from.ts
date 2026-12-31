import { router } from '@inertiajs/react';

const KEY = 'came-from';
export const EDITORS = /^\/(a|photo|video|sound)\//;

/** Every saved version of a picture or a video is a page of its own, so the history alone does not lead out of an editor. */
export function rememberPlaces() {
    router.on('navigate', ({ detail }) => {
        if (!EDITORS.test(detail.page.url)) {
            sessionStorage.setItem(KEY, detail.page.url);
        }
    });
}

export const cameFrom = () => sessionStorage.getItem(KEY) ?? '/library';
