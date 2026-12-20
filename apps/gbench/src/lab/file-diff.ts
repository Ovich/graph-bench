// A file's change as unified hunks (call-labs#D22): lines kept, removed and added, three lines of context.

const CONTEXT_LINES = 3;

type DiffLine = { mark: " " | "-" | "+"; text: string };

function diffLines(before: string[], after: string[]): DiffLine[] {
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

/** `--- a/<file>`, `+++ b/<file>`, then each hunk with its `@@` line. */
export function unifiedDiff(
	file: string,
	before: string,
	after: string,
): string[] {
	// lines match whatever their endings: a `\r` alone does not make a line changed, and is said once
	const lines = diffLines(before.split(/\r?\n/), after.split(/\r?\n/));
	const changed = lines.flatMap((line, index) =>
		line.mark === " " ? [] : [index],
	);
	if (changed.length === 0) return [];
	const endings = (text: string) => (text.includes("\r\n") ? "CRLF" : "LF");
	const out = [
		`--- a/${file}`,
		`+++ b/${file}`,
		...(endings(before) === endings(after)
			? []
			: [`line endings: ${endings(before)} → ${endings(after)}`]),
	];
	let at = 0;
	while (at < changed.length) {
		const start = Math.max(0, (changed[at] ?? 0) - CONTEXT_LINES);
		let end = (changed[at] ?? 0) + CONTEXT_LINES;
		while (
			at + 1 < changed.length &&
			(changed[at + 1] ?? 0) - CONTEXT_LINES <= end + 1
		) {
			at++;
			end = (changed[at] ?? 0) + CONTEXT_LINES;
		}
		end = Math.min(lines.length - 1, end);
		const hunk = lines.slice(start, end + 1);
		const oldStart =
			lines.slice(0, start).filter((line) => line.mark !== "+").length + 1;
		const newStart =
			lines.slice(0, start).filter((line) => line.mark !== "-").length + 1;
		out.push(
			`@@ -${oldStart},${hunk.filter((line) => line.mark !== "+").length} +${newStart},${hunk.filter((line) => line.mark !== "-").length} @@`,
			...hunk.map((line) => `${line.mark}${line.text}`),
		);
		at++;
	}
	return out;
}
