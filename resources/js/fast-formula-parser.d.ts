declare module 'fast-formula-parser' {
    interface Position {
        sheet: string;
        row: number;
        col: number;
    }

    export class FormulaParser {
        constructor(config: {
            onCell: (cell: Position) => unknown;
            onRange: (range: { sheet: string; from: Position; to: Position }) => unknown[][];
        });
        parse(formula: string, position: Position): unknown;
    }

    export default FormulaParser;
}
