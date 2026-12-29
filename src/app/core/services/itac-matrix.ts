/** Splits a flat iTAC array into a 2D table with a fixed width. */
export function toMatrix(values: (string | number)[], width: number): string[][] {
  const rows: string[][] = [];
  for (let i = 0; i < values.length; i += width) {
    rows.push(values.slice(i, i + width).map(String));
  }
  return rows;
}
