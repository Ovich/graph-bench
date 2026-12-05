// A graph's input schema read for a first input (D16, D40 (8), fixes#D7): its `$ref`s followed, an example built from its
// defaults, or a skeleton of its required fields for the agent to fill.
import { SCHEMA_DEPTH_MOST } from "./consts";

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

/** A schema with its `$ref` followed (`#/$defs/…`, `#/definitions/…`) and its `allOf` merged (R18). */
function resolved(schema: JsonSchema, root: JsonSchema, depth = 0): JsonSchema {
	if (depth > SCHEMA_DEPTH_MOST) return schema;
	let resolvedSchema = schema;
	if (schema.$ref) {
		const name = schema.$ref.split("/").pop() ?? "";
		const target = root.$defs?.[name] ?? root.definitions?.[name];
		if (target)
			resolvedSchema = {
				...resolved(target, root, depth + 1),
				...omitRef(schema),
			};
	}
	if (resolvedSchema.allOf?.length) {
		const parts = resolvedSchema.allOf.map((part) =>
			resolved(part, root, depth + 1),
		);
		const merged: JsonSchema = {
			...resolvedSchema,
			allOf: undefined,
			properties: { ...resolvedSchema.properties },
			required: [...(resolvedSchema.required ?? [])],
		};
		for (const part of parts) {
			Object.assign(merged, part, {
				properties: merged.properties,
				required: merged.required,
				allOf: undefined,
			});
			Object.assign(merged.properties ?? {}, part.properties);
			merged.required?.push(...(part.required ?? []));
		}
		resolvedSchema = merged;
	}
	return resolvedSchema;
}

function omitRef(schema: JsonSchema): JsonSchema {
	const { $ref: _ref, ...rest } = schema;
	return rest;
}

/** One value for a schema: its default, its first example, else an object built from its properties (nested). */
function exampleValueOf(
	schema: JsonSchema,
	root: JsonSchema,
	depth: number,
): { found: boolean; value?: unknown } {
	const full = resolved(schema, root, depth);
	if ("default" in full) return { found: true, value: full.default };
	if (full.examples?.length) return { found: true, value: full.examples[0] };
	if (full.properties && depth < SCHEMA_DEPTH_MOST) {
		const example: Record<string, unknown> = {};
		for (const [name, property] of Object.entries(full.properties)) {
			const built = exampleValueOf(property, root, depth + 1);
			if (built.found) example[name] = built.value;
		}
		const missing = (full.required ?? []).filter((name) => !(name in example));
		return missing.length === 0
			? { found: true, value: example }
			: { found: false };
	}
	return { found: false };
}

/** An input built from the input schema: each property's default, else its first example, nested objects built alike; undefined when a required one has none (D16, D40 (8)). */
export function exampleFromSchema(schema: unknown): unknown {
	const root = schema as JsonSchema | undefined;
	if (!root || typeof root !== "object") return undefined;
	const full = resolved(root, root, 0);
	if (!full.properties) return full.required?.length ? undefined : {};
	const { default: _default, examples: _examples, ...shape } = full;
	const built = exampleValueOf(shape, root, 0);
	return built.found ? built.value : undefined;
}
