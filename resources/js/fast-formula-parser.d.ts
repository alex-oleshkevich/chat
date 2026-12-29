declare module 'fast-formula-parser' {
    export interface Position {
        sheet: string;
        row: number;
        col: number;
    }

    export interface FormulaArgument {
        value: unknown;
        omitted?: boolean;
    }

    export type FormulaFunction = (...args: FormulaArgument[]) => unknown;

    export class FormulaParser {
        static FormulaError: new (name: string) => Error;
        constructor(config: {
            functions?: Record<string, FormulaFunction>;
            onCell: (cell: Position) => unknown;
            onRange: (range: { sheet: string; from: Position; to: Position }) => unknown[][];
        });
        functions: Record<string, FormulaFunction>;
        funsNeedContext: string[];
        funsNeedContextAndNoDataRetrieve: string[];
        parse(formula: string, position: Position): unknown;
    }

    export default FormulaParser;
}
