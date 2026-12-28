// Two texts compared line by line (a longest common subsequence): each line kept, removed or added, in order.

export interface DiffLine {
	sign: " " | "-" | "+";
	text: string;
}

/** Past this many lines on a side, the texts are shown whole, removed then added: the table would be too large. */
const DIFF_LINES_MAX = 2_000;

/**
 * Line endings are compared apart: a line that differs only by its `\r` is the same line here, and `lineEndingsOf`
 * says the change once. They are sent to the API as they are, so the change is said, never hidden.
 */
export function lineDiffOf(before: string, after: string): DiffLine[] {
	const left = before.split("\n").map(withoutCr);
	const right = after.split("\n").map(withoutCr);
	// the lines both start and end with are kept as they are: only what is between them is compared
	const most = Math.min(left.length, right.length);
	let head = 0;
	while (head < most && left[head] === right[head]) head++;
	let tail = 0;
	while (tail < most - head && left.at(-1 - tail) === right.at(-1 - tail))
		tail++;
	const kept = (lines: string[]) =>
		lines.map((text): DiffLine => ({ sign: " ", text }));
	return [
		...kept(left.slice(0, head)),
		...middleDiffOf(
			left.slice(head, left.length - tail),
			right.slice(head, right.length - tail),
		),
		...kept(left.slice(left.length - tail)),
	];
}

function middleDiffOf(left: string[], right: string[]): DiffLine[] {
	if (left.length > DIFF_LINES_MAX || right.length > DIFF_LINES_MAX)
		return [
			...left.map((text) => ({ sign: "-" as const, text })),
			...right.map((text) => ({ sign: "+" as const, text })),
		];
	// common at (i, j): the longest common run of left[i..] and right[j..], one flat table.
	const width = right.length + 1;
	const common = new Int32Array((left.length + 1) * width);
	const at = (i: number, j: number) => common[i * width + j] ?? 0;
	for (let i = left.length - 1; i >= 0; i--)
		for (let j = right.length - 1; j >= 0; j--)
			common[i * width + j] =
				left[i] === right[j]
					? at(i + 1, j + 1) + 1
					: Math.max(at(i + 1, j), at(i, j + 1));
	const lines: DiffLine[] = [];
	let i = 0;
	let j = 0;
	while (i < left.length || j < right.length) {
		const kept = left[i];
		const added = right[j];
		if (kept !== undefined && kept === added) {
			lines.push({ sign: " ", text: kept });
			i++;
			j++;
		} else if (
			kept !== undefined &&
			(added === undefined || at(i + 1, j) >= at(i, j + 1))
		) {
			lines.push({ sign: "-", text: kept });
			i++;
		} else {
			lines.push({ sign: "+", text: added ?? "" });
			j++;
		}
	}
	return lines;
}

const withoutCr = (line: string) =>
	line.endsWith("\r") ? line.slice(0, -1) : line;

const crlfCount = (text: string) => (text.match(/\r\n/g) ?? []).length;

/** `line endings: LF → CRLF on 16 lines`, when the two texts end their lines differently; else undefined. */
export function lineEndingsOf(before: string, after: string) {
	const was = crlfCount(before);
	const is = crlfCount(after);
	if (was === is) return undefined;
	return is > was
		? `line endings: LF → CRLF on ${is - was} ${is - was === 1 ? "line" : "lines"}`
		: `line endings: CRLF → LF on ${was - is} ${was - is === 1 ? "line" : "lines"}`;
}
