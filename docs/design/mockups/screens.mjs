import { chat } from './s-chat.mjs';
import { media } from './s-media.mjs';
import { artifacts } from './s-artifacts.mjs';
import { team } from './s-team.mjs';
import { loopsPage } from './s-loops.mjs';
import { admins, personal } from './s-admin.mjs';
import { mobile } from './s-mobile.mjs';
import { docs } from './s-docs.mjs';
import { skillsPage } from './s-skills.mjs';
import { plansPage } from './s-plans.mjs';
import { appPages } from './s-pages-more.mjs';
import { modelsPage } from './s-models.mjs';
const pick = (p, id) => {
    const s = p.screens.find((x) => x.id === id);
    return { ...s, id: `${id}Dark`, title: `${s.title}, тёмная тема`, dark: 1 };
};
const dark = {
    id: 'dark',
    name: '9. Тёмная тема',
    screens: [
        pick(chat, 'Main'),
        pick(media, 'Studio'),
        pick(artifacts, 'Design'),
        pick(team, 'Room'),
        pick(loopsPage, 'Loops'),
        pick(admins, 'Usage'),
        pick(docs, 'LongChat'),
        pick(docs, 'SheetGen'),
        pick(docs, 'FileRead'),
        pick(skillsPage, 'AppInChat'),
        pick(skillsPage, 'FormUI'),
        pick(plansPage, 'Plan'),
        pick(plansPage, 'AProfit'),
    ],
};
export const pages = [chat, media, artifacts, team, loopsPage, admins, personal, mobile, dark, docs, skillsPage, plansPage, modelsPage, ...appPages];
