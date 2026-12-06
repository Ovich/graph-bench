// A GET of the instance's read API: its JSON, or the problem in words; never a throw.

export type JsonReading<T> = { value: T } | { problem: string };

export async function readJson<T>(path: string): Promise<JsonReading<T>> {
	try {
		const response = await fetch(path);
		if (!response.ok)
			return { problem: `${response.status} ${await response.text()}` };
		return { value: (await response.json()) as T };
	} catch (error) {
		return { problem: String(error) };
	}
}

/** JSON found in a string (graph-bench-large-state#D17): the text before it, and the object or list it holds. */
export interface JsonInText {
	prefix: string;
	value: unknown;
}

const asContainer = (text: string): unknown => {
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
