import type { Fusion } from "../src/modules/search/ranking.js";
import { metricNames, type Scores } from "./metrics.js";

export interface GridRow extends Fusion { overall: Scores; exact: Scores }
const same = (a: number, b: number) => Math.abs(a - b) < 1e-9;

// The selection rule, fixed before the grid was run. The last row must be the previous setting.
export function chooseSetting(rows: GridRow[]): GridRow {
  const previous = rows.at(-1)!;
  const allowed = rows.filter(row => metricNames.every(name => row.exact[name] > previous.exact[name] - 1e-9));
  const keys: ((row: GridRow) => number)[] = [
    row => row.overall.mrr, row => row.overall.recall5, row => row.overall.recall10, row => row.lexicalWeight, row => -row.lexicalTop,
  ];
  return allowed.toSorted((a, b) => {
    const key = keys.find(key => !same(key(a), key(b)));
    return key ? key(b) - key(a) : 0;
  })[0]!;
}
