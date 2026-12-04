// What a run is given (D15, D16): the input from JSON, a file, stdin, `@last` or `@example`; a resume's value.

export type Parsed = { ok: true; value: unknown } | { ok: false; why: string };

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

type JsonSchema = {
	type?: string | string[];
	properties?: Record<string, JsonSchema>;
	required?: string[];
	default?: unknown;
	examples?: unknown[];
	$ref?: string;
	allOf?: JsonSchema[];
	definitions?: Record<string, JsonSchema>;
	$defs?: Record<string, JsonSchema>;
};

/** An input built from the input schema: each property's default, else its first example; undefined when a required one has neither (D16). */
export function exampleFromSchema(schema: unknown): unknown {
	const root = schema as JsonSchema | undefined;
	if (!root || typeof root !== "object") return undefined;
	const properties = root.properties ?? {};
	const example: Record<string, unknown> = {};
	for (const [name, property] of Object.entries(properties)) {
		if ("default" in property) example[name] = property.default;
		else if (property.examples?.length) example[name] = property.examples[0];
	}
	const missing = (root.required ?? []).filter((name) => !(name in example));
	return missing.length === 0 ? example : undefined;
}
