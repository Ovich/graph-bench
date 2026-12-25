// Two texts compared line by line.

export type DiffLine = { mark: " " | "-" | "+"; text: string };

/** `after`'s lines beside `before`'s: kept, removed, added, by their longest common subsequence. */
export function diffLines(before: string[], after: string[]): DiffLine[] {
	const rows = before.length;
	const columns = after.length;
	// the longest common subsequence's lengths, from the end
	const common: number[][] = Array.from({ length: rows + 1 }, () =>
		new Array<number>(columns + 1).fill(0),
	);
	for (let row = rows - 1; row >= 0; row--)
		for (let column = columns - 1; column >= 0; column--)
			(common[row] as number[])[column] =
				before[row] === after[column]
					? (common[row + 1]?.[column + 1] ?? 0) + 1
					: Math.max(
							common[row + 1]?.[column] ?? 0,
							common[row]?.[column + 1] ?? 0,
						);
	const lines: DiffLine[] = [];
	let row = 0;
	let column = 0;
	while (row < rows || column < columns) {
		if (row < rows && column < columns && before[row] === after[column]) {
			lines.push({ mark: " ", text: before[row] ?? "" });
			row++;
			column++;
		} else if (
			row < rows &&
			(column >= columns ||
				(common[row + 1]?.[column] ?? 0) >= (common[row]?.[column + 1] ?? 0))
		) {
			lines.push({ mark: "-", text: before[row] ?? "" });
			row++;
		} else {
			lines.push({ mark: "+", text: after[column] ?? "" });
			column++;
		}
	}
	return lines;
}
