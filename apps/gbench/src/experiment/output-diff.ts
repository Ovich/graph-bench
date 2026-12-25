// Two outputs' lines that differ. An output is often a state, or a JSON text a model wrote, that holds a long text as one
// string: that text is compared by its own lines, wherever it sits, each changed one with the field it belongs to
// (runs-cases-waves, section 3). Everything else reads as it is written.
import { type DiffLine, diffLines } from "../lib/line-diff";

export interface ChangedLine extends DiffLine {
	/** Where the text this is a line of sits: `shown`, `items[1].text`. */
	field?: string;
}

export interface LinesDiff {
	same: number;
	changed: ChangedLine[];
}

interface Line {
	text: string;
	field?: string;
	/** What makes it the same line on the other side: an item's place in its list is not part of it. */
	key: string;
}

/** The text's lines, whatever their endings: a `\r` alone does not make a line changed. */
const linesOf = (text: string) => text.split(/\r?\n/);

/** A place in an output as it is shown, `items[1].text`, and as it is matched on the other side, `items[].text`. */
interface Place {
	shown: string;
	matched: string;
}
const TOP: Place = { shown: "", matched: "" };
const fieldIn = ({ shown, matched }: Place, name: string): Place => ({
	shown: shown ? `${shown}.${name}` : name,
	matched: matched ? `${matched}.${name}` : name,
});
const itemIn = ({ shown, matched }: Place, at: number): Place => ({
	shown: `${shown}[${at}]`,
	matched: `${matched}[]`,
});

type JsonHolder = Record<string, unknown> | unknown[];

const parsed = (text: string): unknown => {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
};
const holderIn = (text: string): JsonHolder | undefined => {
	const value = parsed(text);
	return typeof value === "object" && value !== null
		? (value as JsonHolder)
		: undefined;
};

/** A text's parts: lines as they are, and the JSON between them, a changed field of a whole graph's state under its name. */
type TextPart =
	| { line: string }
	| { json: unknown; name?: string; raw: string[] };

/** `reply: "…"`, `messages (+2): […]`: how a whole graph's final state says each field it changed. */
const STATE_FIELD = /^([^\s:]+)(?: \(\+\d+\))?: (["[{].*)$/;

function partsOf(text: string): TextPart[] {
	const lines = linesOf(text);
	const parts: TextPart[] = [];
	for (let at = 0; at < lines.length; at++) {
		const line = lines[at] ?? "";
		const [, name, value] = STATE_FIELD.exec(line) ?? [];
		const held = name && value ? parsed(value) : undefined;
		if (name && held !== undefined) {
			parts.push({ json: held, name, raw: [line] });
			continue;
		}
		const opened = /^(\s*)([[{])/.exec(line);
		if (opened) {
			const alone = holderIn(line);
			const closing = `${opened[1]}${opened[2] === "{" ? "}" : "]"}`;
			const end = alone
				? at
				: lines.findIndex((each, k) => k > at && each.trimEnd() === closing);
			const raw = lines.slice(at, end + 1);
			const json = alone ?? (end > at ? holderIn(raw.join("\n")) : undefined);
			if (json) {
				parts.push({ json, raw });
				at = end;
				continue;
			}
		}
		parts.push({ line });
	}
	return parts;
}

const childrenOf = (value: JsonHolder, place: Place): [Place, unknown][] =>
	Array.isArray(value)
		? value.map((each, at) => [itemIn(place, at), each])
		: Object.entries(value).map(([name, each]) => [fieldIn(place, name), each]);

const placeOf = (part: { name?: string }, place: Place) =>
	part.name === undefined ? place : fieldIn(place, part.name);

/** The places of the texts read by their lines: those of several lines, and those that hold such a text in JSON. */
function longTextsIn(value: unknown, place: Place): string[] {
	if (typeof value === "object" && value !== null)
		return childrenOf(value as JsonHolder, place).flatMap(([at, each]) =>
			longTextsIn(each, at),
		);
	if (typeof value !== "string") return [];
	const within = longTextsWithin(value, place);
	return within.length || linesOf(value).length > 1
		? [place.matched, ...within]
		: [];
}
const longTextsWithin = (text: string, place: Place): string[] =>
	partsOf(text).flatMap((part) =>
		"line" in part ? [] : longTextsIn(part.json, placeOf(part, place)),
	);

/** A text's lines, those of the `long` texts it holds each on its own; the same places are opened on both sides. */
function textLines(
	text: string,
	place: Place,
	long: ReadonlySet<string>,
): Line[] {
	const lineOf = (line: string, { shown, matched }: Place): Line => ({
		text: line,
		...(shown ? { field: shown } : {}),
		key: `${matched}\n${line}`,
	});
	const isOpen = (value: unknown, at: Place): boolean =>
		typeof value === "string"
			? long.has(at.matched)
			: typeof value === "object" &&
				value !== null &&
				childrenOf(value as JsonHolder, at).some(([its, each]) =>
					isOpen(each, its),
				);
	const valueLines = (
		value: unknown,
		at: Place,
		{ before, after }: { before: string; after: string },
	): Line[] => {
		if (!isOpen(value, at))
			return linesOf(JSON.stringify(value, null, 2)).map(
				(line, k, { length }) =>
					lineOf(
						`${k ? (/^\s*/.exec(before)?.[0] ?? "") : before}${line}${k === length - 1 ? after : ""}`,
						place,
					),
			);
		if (typeof value === "string") return textLines(value, at, long);
		const indent = /^\s*/.exec(before)?.[0] ?? "";
		const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
		const children = childrenOf(value as JsonHolder, at);
		const names = Array.isArray(value) ? [] : Object.keys(value as object);
		return [
			lineOf(`${before}${open}`, place),
			...children.flatMap(([its, each], k) =>
				valueLines(each, its, {
					before: `${indent}  ${names[k] === undefined ? "" : `${JSON.stringify(names[k])}: `}`,
					after: k < children.length - 1 ? "," : "",
				}),
			),
			lineOf(`${indent}${close}${after}`, place),
		];
	};
	return partsOf(text).flatMap((part) => {
		if ("line" in part) return [lineOf(part.line, place)];
		const at = placeOf(part, place);
		return isOpen(part.json, at)
			? valueLines(part.json, at, {
					before: part.name === undefined ? "" : `${part.name}: `,
					after: "",
				})
			: part.raw.map((line) => lineOf(line, place));
	});
}

/** The lines that differ, and how many don't: the ends the two share are set aside first, a long output being mostly the same. */
function linesDiff(one: readonly Line[], other: readonly Line[]): LinesDiff {
	const least = Math.min(one.length, other.length);
	let head = 0;
	while (head < least && one[head]?.key === other[head]?.key) head++;
	let tail = 0;
	while (
		tail < least - head &&
		one.at(-1 - tail)?.key === other.at(-1 - tail)?.key
	)
		tail++;
	const removed = one.slice(head, one.length - tail);
	const added = other.slice(head, other.length - tail);
	const keysOf = (lines: Line[]) => lines.map(({ key }) => key);
	const between = diffLines(keysOf(removed), keysOf(added));
	const isBracket = ({ text }: Line) => /^\s*[[\]{}],?$/.test(text);
	const same = one.slice(0, head).concat(one.slice(one.length - tail));
	const changed: ChangedLine[] = [];
	let [from, to] = [0, 0];
	for (const { mark } of between) {
		const line = mark === "+" ? added[to] : removed[from];
		if (mark !== "+") from++;
		if (mark !== "-") to++;
		if (!line) continue;
		if (mark === " ") same.push(line);
		else {
			const { text, field } = line;
			changed.push({ mark, text, ...(field ? { field } : {}) });
		}
	}
	// where a text is read out of its state, the state's own brackets are no lines of it
	const isRead = [...one, ...other].some(({ field }) => field);
	return {
		same: isRead ? same.filter((each) => !isBracket(each)).length : same.length,
		changed,
	};
}

/** Two texts as they are written, line by line. */
export function textDiff(before: string, after: string): LinesDiff {
	const asWritten = (text: string): Line[] =>
		linesOf(text).map((line) => ({ text: line, key: line }));
	return linesDiff(asWritten(before), asWritten(after));
}

/** Two outputs, the texts held in their JSON line by line. */
export function outputDiff(before: string, after: string): LinesDiff {
	const long = new Set(
		[before, after].flatMap((text) => longTextsWithin(text, TOP)),
	);
	if (!long.size) return textDiff(before, after);
	const read = linesDiff(
		textLines(before, TOP, long),
		textLines(after, TOP, long),
	);
	// two that read the same and are not written so differ by their JSON alone: said as it is written
	const written = (text: string) => text.replace(/\r(?=\n)|\\+r(?=\\+n)/g, "");
	return read.changed.length || written(before) === written(after)
		? read
		: textDiff(before, after);
}

/** The changed lines as `show` prints them, each field named once over its own. */
export const changedLines = (changed: readonly ChangedLine[]): string[] =>
	changed.flatMap(({ mark, text, field }, at) => [
		...(field && field !== changed[at - 1]?.field ? [`  in ${field}:`] : []),
		`  ${mark} ${text}`,
	]);
