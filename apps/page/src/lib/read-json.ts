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
export const NO_ANSWER = "no answer from the bench";

export interface RepeatedRead {
	again(): void;
	stop(): void;
}

/**
 * One path read at each `again`, one read at a time: what is asked while one is in flight is one more read after it.
 * A failed read keeps the last good value.
 */
export function repeatedRead<T>(
	path: string,
	onReading: (reading: JsonReading<T>) => void,
): RepeatedRead {
	const stopped = new AbortController();
	let inFlight = false;
	let due = false;
	let held: JsonReading<T> | undefined;
	const again = async () => {
		due = true;
		if (inFlight) return;
		inFlight = true;
		while (due) {
			due = false;
			const answer = await readJson<T>(path, stopped.signal);
			if (stopped.signal.aborted) return;
			held =
				"problem" in answer && held && "value" in held
					? { value: held.value, failed: answer.problem }
					: answer;
			onReading(held);
		}
		inFlight = false;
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
