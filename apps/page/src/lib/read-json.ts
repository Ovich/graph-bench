// A GET of the instance's read API: its JSON, or the problem in words; never a throw.

/** `failed`: the value is the last one read, and why the read after it failed. */
export type JsonReading<T> =
	| { value: T; failed?: string }
	| { problem: string };

export async function readJson<T>(
	path: string,
	signal?: AbortSignal,
): Promise<JsonReading<T>> {
	try {
		const response = await fetch(path, { signal });
		if (!response.ok)
			return { problem: `${response.status} ${await response.text()}` };
		return { value: (await response.json()) as T };
	} catch (error) {
		// the bench away: said in words, never the browser's error; an abort is the caller's own
		return {
			problem:
				(error as Error).name === "AbortError" ? String(error) : NO_ANSWER,
		};
	}
}

/** A read the bench did not answer at all, as a failed read says it. */
const NO_ANSWER = "no answer from the bench";

export interface RepeatedRead {
	again(): void;
	stop(): void;
}

/** A path is read this often at most: a line at work writes many times a second, and answering a page never slows it
 * (AGENTS.md rule 0f, F41). */
const READ_EVERY_MS = 1_000;

/**
 * One path read at each `again`, one read at a time and `everyMs` apart: what is asked meanwhile is one more read after it.
 * A failed read keeps the last good value.
 */
export function repeatedRead<T>(
	path: string,
	onReading: (reading: JsonReading<T>) => void,
	everyMs: number = READ_EVERY_MS,
): RepeatedRead {
	const stopped = new AbortController();
	let isReading = false;
	let nextAt = 0;
	let due = false;
	let held: JsonReading<T> | undefined;
	const again = async () => {
		due = true;
		if (isReading) return;
		isReading = true;
		while (due) {
			const early = nextAt - performance.now();
			if (early > 0) await new Promise((wait) => setTimeout(wait, early));
			if (stopped.signal.aborted) return;
			due = false;
			nextAt = performance.now() + everyMs;
			const answer = await readJson<T>(path, stopped.signal);
			if (stopped.signal.aborted) return;
			held =
				"problem" in answer && held && "value" in held
					? { value: held.value, failed: answer.problem }
					: answer;
			onReading(held);
		}
		isReading = false;
	};
	return { again, stop: () => stopped.abort() };
}

/** JSON found in a string (graph-bench-large-state#D17): the text before it, and the object or list it holds. */
interface JsonInText {
	prefix: string;
	value: unknown;
}

/** The object or list a text is, the whole of it; undefined when it is none, or broken. */
export const asContainer = (text: string): unknown => {
	try {
		const value: unknown = JSON.parse(text);
		return value !== null && typeof value === "object" ? value : undefined;
	} catch {
		return undefined;
	}
};

function foundIn(text: string): JsonInText | null {
	const trimmed = text.trim();
	const whole = asContainer(trimmed);
	if (whole !== undefined) return { prefix: "", value: whole };
	const at = trimmed.search(/[[{]/);
	if (at <= 0) return null;
	const after = asContainer(trimmed.slice(at));
	return after === undefined
		? null
		: { prefix: trimmed.slice(0, at).trimEnd(), value: after };
}

/**
 * The JSON a string holds, whole or after a text prefix, escaped JSON unescaped once; null when it holds none, or
 * only a scalar.
 */
export function jsonInText(text: string): JsonInText | null {
	if (!/[[{]/.test(text)) return null;
	const found = foundIn(text);
	if (found || !text.includes('\\"')) return found;
	try {
		const unescaped: unknown = JSON.parse(`"${text}"`);
		return typeof unescaped === "string" ? foundIn(unescaped) : null;
	} catch {
		return null;
	}
}

/** A sent text cut into what it is made of, in order: words, and each JSON object or list, fenced or bare. */
export type Piece = { words: string } | { json: unknown };

/** The end of the object or list opening at `from`, its strings skipped; -1 when it never closes. */
function endOf(text: string, from: number): number {
	let depth = 0;
	let isQuoted = false;
	for (let at = from; at < text.length; at++) {
		const each = text[at];
		if (isQuoted) {
			if (each === "\\") at++;
			else if (each === '"') isQuoted = false;
		} else if (each === '"') isQuoted = true;
		else if (each === "{" || each === "[") depth++;
		else if ((each === "}" || each === "]") && --depth === 0) return at + 1;
	}
	return -1;
}

/** Shorter JSON among words reads as well in its sentence. */
const JSON_MIN_CHARS = 60;

function cutOf(text: string): Piece[] {
	const pieces: Piece[] = [];
	let kept = 0;
	const words = (to: number) => {
		const said = text.slice(kept, to).replace(/^\n+|\s+$/g, "");
		if (said) pieces.push({ words: said });
	};
	const opens = /[[{](?=\s*["{[\]}])/g;
	for (let found = opens.exec(text); found; found = opens.exec(text)) {
		const end = endOf(text, found.index);
		if (end < 0 || end - found.index < JSON_MIN_CHARS) continue;
		const value = asContainer(text.slice(found.index, end));
		if (value === undefined) continue;
		// a code fence around it goes with it
		const fence = /```(?:json)?\s*$/.exec(text.slice(kept, found.index));
		words(fence ? found.index - fence[0].length : found.index);
		pieces.push({ json: value });
		const closing = fence ? /^\s*```/.exec(text.slice(end))?.[0] : undefined;
		kept = end + (closing?.length ?? 0);
		opens.lastIndex = kept;
	}
	words(text.length);
	return pieces;
}

/**
 * A text's pieces. A text that is only an object or a list is that one piece, however short; escaped JSON is unescaped
 * once, as `jsonInText` does.
 */
export function piecesOf(text: string): Piece[] {
	const whole = asContainer(text.trim());
	if (whole !== undefined) return [{ json: whole }];
	const pieces = cutOf(text);
	if (pieces.some((each) => "json" in each) || !text.includes('\\"'))
		return pieces;
	try {
		const unescaped: unknown = JSON.parse(`"${text}"`);
		if (typeof unescaped !== "string") return pieces;
		const read = piecesOf(unescaped);
		return read.some((each) => "json" in each) ? read : pieces;
	} catch {
		return pieces;
	}
}
