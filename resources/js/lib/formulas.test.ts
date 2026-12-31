import { expect, test } from 'vite-plus/test';
import { calculator, count, type Cell } from './formulas';

const rows: Cell[][] = [
    ['Город', 'Товар', 'Продажи', 'Дата', 'Поток'],
    ['Минск', 'Кофе', 10, '2026-01-05', -100],
    ['минск', 'Чай', 3, '2026-01-20', 60],
    ['Брест', 'Кофе', null, '2026-02-01', 60],
    ['Брест', 'кофейник', 1, '2026-02-10', null],
    ['Минск', 'Кофе', 20, '2026-03-01', null],
    ['Гомель', 'Чай', 'нет', '2026-03-05', null],
];

async function answer(formula: string) {
    const counted = await count({ sheets: [{ name: 'A', rows: [...rows, [formula]] }] });

    return counted[0][rows.length][0];
}

test.each<[string, Cell]>([
    ['=MEDIAN(C2:C7)', 6.5],
    ['=MEDIAN(3,1,10)', 3],
    ['=median(C2:C7)', 6.5],
    ['=MODE(E2:E7)', 60],
    ['=MODE(C2:C7)', '#N/A'],
    ['=SUMIFS(C2:C7,A2:A7,"МИНСК",B2:B7,"Кофе")', 30],
    ['=SUMIFS(C2:C7,C2:C7,">=3",C2:C7,"<20")', 13],
    ['=SUMIFS(C2:C7,D2:D7,">=2026-01-10",D2:D7,"<=2026-03-01")', 24],
    ['=SUMIFS(C2:C6,A2:A7,"Минск")', '#VALUE!'],
    ['=COUNTIFS(A2:A7,"Минск",B2:B7,"<>Чай")', 2],
    ['=AVERAGEIFS(C2:C7,B2:B7,"кофе")', 15],
    ['=AVERAGEIFS(C2:C7,A2:A7,"Гродно")', '#DIV/0!'],
    ['=MAXIFS(C2:C7,A2:A7,"Минск")', 20],
    ['=MINIFS(C2:C7,A2:A7,"Минск")', 3],
    ['=COUNTIF(B2:B7,"коф*")', 4],
    ['=COUNTIF(B2:B7,"ча?")', 2],
    ['=COUNTIF(C2:C7,"")', 1],
    ['=SUMIF(A2:A7,"минск",C2:C7)', 33],
    ['=SUMIF(C2:C7,">3")', 30],
    ['=AVERAGEIF(A2:A7,A2,C2:C7)', 11],
    ['=COUNTBLANK(C2:C7)', 1],
    ['=COUNTA(C2:C7)', 5],
    ['=LARGE(C2:C7,2)', 10],
    ['=SMALL(C2:C7,1)', 1],
    ['=RANK(C2,C2:C7)', 2],
    ['=RANK(C2,C2:C7,1)', 3],
    ['=QUARTILE(C2:C7,1)', 2.5],
    ['=PERCENTILE(C2:C7,0.5)', 6.5],
    ['=ROUND(STDEV(C2:C7),4)', 8.5829],
    ['=ROUND(STDEV.P(C2:C7),4)', 7.433],
    ['=ROUND(VAR.S(C2:C7),4)', 73.6667],
    ['=STDEV(C2)', '#DIV/0!'],
    ['=INDEX(C2:C7,MATCH("чай",B2:B7,0))', 3],
    ['=MATCH(5,C2:C3,-1)', 1],
    ['=MATCH("Гродно",A2:A7,0)', '#N/A'],
    ['=VLOOKUP("гомель",A2:C7,2,FALSE)', 'Чай'],
    ['=XLOOKUP("Гомель",A2:A7,B2:B7)', 'Чай'],
    ['=XLOOKUP("Гродно",A2:A7,B2:B7,"нет такого")', 'нет такого'],
    ['=CHOOSE(2,"а","б")', 'б'],
    ['=SWITCH(A2,"Брест",1,"Минск",2,0)', 2],
    ['=SWITCH(A7,"Брест",1,"Минск",2,0)', 0],
    ['=ROUND(PMT(0.12/12,12,1000),2)', -88.85],
    ['=ROUND(FV(0.01,12,-100),2)', 1268.25],
    ['=ROUND(IRR(E2:E7),4)', 0.1307],
    ['=ROUND(NPV(0.1,E3:E7),2)', 104.13],
    ['=TEXTJOIN(", ",TRUE,B2:B3,C4,"да")', 'Кофе, Чай, да'],
    ['=LEN("мир")', 3],
    ['=UPPER(A4)', 'БРЕСТ'],
    ['=SUBSTITUTE("1-2-3","-","/")', '1/2/3'],
    ['=VALUE("1 200,5")', 1200.5],
    ['=VALUE("1,200.5")', 1200.5],
    ['=VALUE("нет")', '#VALUE!'],
    ['=MEDIAN(C2:C7,1/0)', '#DIV/0!'],
    ['=IFERROR(MEDIAN(B2:B7),"пусто")', 'пусто'],
    ['=SUM(MEDIAN(C2:C7),SUMIFS(C2:C7,A2:A7,"Брест"))', 7.5],
])('%s gives %s', async (formula, wanted) => {
    expect(await answer(formula)).toBe(wanted);
});

test('a formula stays blank until it can be counted', () => {
    const read = calculator({ sheets: [{ name: 'A', rows: [[2, '=A1*2']] }] }, undefined);

    expect([read('A', 1, 1), read('A', 1, 2)]).toEqual([2, null]);
});

test('a long chain of savings by month is counted at once', async () => {
    const months: Cell[][] = [[100, '=A1']];
    for (let month = 2; month <= 1000; month++) {
        months.push([100, `=B${month - 1}+A${month}`]);
    }
    const started = performance.now();

    const [sheet] = await count({ sheets: [{ name: 'A', rows: months }] });

    expect(sheet[999][1]).toBe(100_000);
    expect(performance.now() - started).toBeLessThan(1000);
});

test('cells that need one another say so', async () => {
    const [sheet] = await count({ sheets: [{ name: 'A', rows: [['=B1', '=A1+1', '=A1']] }] });

    expect(sheet[0]).toEqual(['↻', '↻', '↻']);
});
