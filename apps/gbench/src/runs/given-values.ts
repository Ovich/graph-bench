// What a run is given (D15, D16): the input from JSON, a file, stdin, `@last` or `@example`; a resume's value.

type Parsed = { ok: true; value: unknown } | { ok: false; why: string };

/** Text read from a file or stdin, its UTF-8 BOM skipped (D40 (9)), parsed as JSON. */
export function jsonOf(text: string): Parsed {
	const unmarked = text.replace(/^\uFEFF/, "");
	try {
		return { ok: true, value: JSON.parse(unmarked) };
	} catch (error) {
		return { ok: false, why: (error as Error).message };
	}
}

/** `--value` text: JSON when it parses, else the text as a JSON string (`--value yes` is "yes"); JSON-looking text that fails is refused. */
export function resumeValueOf(text: string): Parsed {
	const parsed = jsonOf(text);
	if (parsed.ok) return parsed;
	const trimmed = text.trim();
	if (trimmed.startsWith("{") || trimmed.startsWith("[")) return parsed;
	return { ok: true, value: text };
}
