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
