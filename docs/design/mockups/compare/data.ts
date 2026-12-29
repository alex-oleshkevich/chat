import type { Message, Model } from '@/types';

const model = (id: number, name: string, weight: number, maker: string): Model => ({
    id,
    name,
    maker,
    weight,
    sees_images: true,
    uses_tools: true,
    featured: true,
});

export const OPUS = model(1, 'Claude Opus 5.6', 1, 'anthropic');
export const ASTRA = model(2, 'GPT-6.3 Astra', 1.3, 'openai');
export const NEON = model(3, 'Gemini 4 Neon', 0.4, 'google');
export const HAIKU = model(4, 'Claude Haiku 5.5', 0.2, 'anthropic');
export const FABLE = model(5, 'Claude Fable 5.2', 2, 'anthropic');
export const THREE = [OPUS, ASTRA, NEON];

export const QUESTION =
    'Магазин просит скидку 20 % на опт от 50 кружек. Кружка стоит 1 800 ₽, себестоимость 950 ₽. Соглашаться? И что записать в договоре?';

export const OPUS_TEXT = `**Да, скидку можно дать.** Новая цена 1 440 ₽, с каждой кружки останется 490 ₽ вместо 850 ₽. Это 34 % от цены.

С партии в 50 кружек выйдет 24 500 ₽ прибыли.

Что записать в договоре:

- скидка 20 % действует от 50 штук в одном заказе;
- предоплата 50 %, остаток до отгрузки;
- кружки проверяют при приёмке, после неё за бой отвечает магазин.`;

export const ASTRA_TEXT = `**Дать можно, но не сразу 20 %.** При цене 1 440 ₽ останется 490 ₽ с кружки, это 34 %. Если начать с 15 %, останется 580 ₽ и будет куда уступать.

Предложите лесенку:

- от 50 штук скидка 15 %;
- от 100 штук скидка 20 %.

В договоре запишите минимальную партию в 50 штук и полную предоплату первого заказа. Кружки проверяют при приёмке, дальше за бой отвечает магазин.`;

export const NEON_TEXT = `**Да, соглашайтесь.** Прибыль с кружки снизится с 850 до 490 ₽, рентабельность составит 27 %. Для опта это нормально.

В договоре укажите:

- минимальный заказ 50 штук и скидку 20 %;
- отсрочку платежа 14 дней, так магазину проще согласиться;
- проверку кружек при приёмке.`;

export const MERGED_TEXT = `**Соглашайтесь на опт, но начните со скидки 15 %.**

| Партия | Скидка | Цена | Остаётся с кружки |
|---|---|---|---|
| от 50 штук | 15 % | 1 530 ₽ | 580 ₽ |
| от 100 штук | 20 % | 1 440 ₽ | 490 ₽ |

Первая партия в 50 кружек принесёт 29 000 ₽ вместо 24 500 ₽ при скидке 20 %.

В договоре запишите:

- минимальную партию 50 штук и обе ступени скидки;
- предоплату 50 %, остаток до отгрузки;
- проверку при приёмке, после неё за бой отвечает магазин.`;

export const NEXT_QUESTION = 'Напиши магазину короткое письмо с этим предложением.';
export const NEXT_TEXT = `Здравствуйте!

Спасибо за интерес к нашим кружкам. Готовы работать с вами оптом: от 50 штук даём скидку 15 %, от 100 штук 20 %. Первый заказ по полной предоплате, отгрузим за две недели.

Если условия подходят, пришлите количество и цвета, а мы подготовим договор.`;

let last = 100;
export function message(role: 'user' | 'assistant', content: string, more: Partial<Message> = {}): Message {
    last += 1;

    return {
        id: last,
        parent_id: last - 1,
        client_id: null,
        role,
        content,
        status: 'done',
        error_code: null,
        model_id: null,
        model_name: null,
        stands_in_for: null,
        created_at: Date.now(),
        duration_ms: 9000,
        versions: [last],
        files: [],
        steps: [],
        sources: [],
        artifacts: [],
        skill: null,
        user_id: null,
        author: null,
        form: null,
        pointed: null,
        screens: [],
        videos: [],
        summary: null,
        ...more,
    } as Message;
}

const chat = (uid: string, title: string, folder_id: number | null, guests = 0) => ({
    uid,
    title,
    folder_id,
    pinned: false,
    answering: false,
    updated_at: Date.now(),
    mine: true,
    guests,
});

export const shared = {
    name: 'Chat',
    locale: 'ru',
    status: null,
    errors: {},
    own_keys_open: false,
    internet: true,
    voice: { hears: true, speaks: true },
    user: { name: 'Ира', email: 'ira@example.com', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone },
    workspace: { id: 1, name: 'Глина', role: 'owner', all: [{ id: 1, name: 'Глина', role: 'owner' }] },
    plan: { computer: false, name: 'Plus', percent: 38, until: null, own_keys: false },
    sidebar: {
        chats: [
            chat('opt', 'Опт для магазина', 1),
            chat('plan', 'План подготовки', 1),
            chat('nabor', 'Подарочные наборы', 1, 2),
            chat('foto', 'Подписи к фото', 2),
            chat('otkr', 'Текст для открытки', null),
            chat('glaz', 'Калькулятор глазури', null),
            chat('post', 'Созвон с поставщиком', null),
        ],
        folders: [
            { id: 1, name: 'Весенняя ярмарка', instructions: '' },
            { id: 2, name: 'Каталог и фото', instructions: '' },
        ],
        news: [],
    },
};
