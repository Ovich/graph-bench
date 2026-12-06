// `--check` (graph-bench-state#D9, #D22): a state against its declared JSON schema, type, enum and required, by path.
import type { MismatchItem } from "@graph-bench/contracts";
import { joinPath } from "./state-paths";

type Schema = Record<string, unknown>;
export type Mismatch = Omit<MismatchItem, "address" | "step">;

const JSON_TYPE_OF: [string, (value: unknown) => boolean][] = [
	["null", (value) => value === null],
	["boolean", (value) => typeof value === "boolean"],
	["integer", (value) => Number.isInteger(value)],
	["number", (value) => typeof value === "number"],
	["string", (value) => typeof value === "string"],
	["array", (value) => Array.isArray(value)],
	[
		"object",
		(value) => !!value && typeof value === "object" && !Array.isArray(value),
	],
];

function typeNameOf(value: unknown): string {
	return JSON_TYPE_OF.find(([, holds]) => holds(value))?.[0] ?? typeof value;
}

/** `$ref: #/$defs/X` resolved against the root schema. */
function resolved(schema: Schema, root: Schema): Schema {
	const ref = schema.$ref;
	if (typeof ref !== "string") return schema;
	const target = ref
		.replace(/^#\//, "")
		.split("/")
		.reduce<unknown>((at, key) => (at as Schema | undefined)?.[key], root);
	return target && typeof target === "object"
		? resolved(target as Schema, root)
		: {};
}

/** A union as the schema publishes it, language-neutral: `A | B`, `…` past the third. */
const UNION_SHOWN = 3;
function unionOf(options: string[]): string {
	return options.length > UNION_SHOWN
		? `${options.slice(0, UNION_SHOWN).join(" | ")} | …`
		: options.join(" | ");
}

/** The declared type in words, for a channel's row and a mismatch's `expected`. */
export function declaredTypeOf(raw: unknown, root: Schema): string {
	if (!raw || typeof raw !== "object") return "not declared";
	const schema = resolved(raw as Schema, root);
	const options = (schema.anyOf ?? schema.oneOf) as Schema[] | undefined;
	if (options)
		return unionOf(options.map((option) => declaredTypeOf(option, root)));
	if (Array.isArray(schema.enum))
		return unionOf(schema.enum.map((value) => JSON.stringify(value)));
	if (schema.type === "array")
		return `array<${declaredTypeOf(schema.items, root)}>`;
	if (typeof (raw as Schema).$ref === "string")
		return (
			String((raw as Schema).$ref)
				.split("/")
				.at(-1) ?? "object"
		);
	if (Array.isArray(schema.type)) return schema.type.join(" | ");
	return typeof schema.type === "string" ? schema.type : "not declared";
}

/** A channel's description: its own, else its `$ref`'s or its items' (`$defs`, V1-6); null when none is declared. */
export function declaredDescriptionOf(
	raw: unknown,
	root: Schema,
): string | null {
	if (!raw || typeof raw !== "object") return null;
	const own = (raw as Schema).description;
	if (typeof own === "string") return own;
	const schema = resolved(raw as Schema, root);
	if (typeof schema.description === "string") return schema.description;
	const options = (schema.anyOf ?? schema.oneOf) as Schema[] | undefined;
	const inner =
		schema.items ?? options?.find((option) => option.type !== "null");
	return inner && inner !== raw ? declaredDescriptionOf(inner, root) : null;
}

function typeHolds(type: unknown, value: unknown): boolean {
	const types = Array.isArray(type) ? type : [type];
	return types.some(
		(each) => JSON_TYPE_OF.find(([name]) => name === each)?.[1](value) ?? true,
	);
}

/** The mismatches of `value` against `raw` at `path`. */
export function mismatchesOf(
	value: unknown,
	raw: unknown,
	root: Schema,
	path = "",
): Mismatch[] {
	if (!raw || typeof raw !== "object") return [];
	const schema = resolved(raw as Schema, root);
	const options = (schema.anyOf ?? schema.oneOf) as Schema[] | undefined;
	if (options) {
		const fits = options.some(
			(option) => mismatchesOf(value, option, root, path).length === 0,
		);
		return fits
			? []
			: [
					{
						path,
						rule: "type",
						expected: declaredTypeOf(schema, root),
						actual: typeNameOf(value),
					},
				];
	}
	if (
		Array.isArray(schema.enum) &&
		!schema.enum.some((each) => JSON.stringify(each) === JSON.stringify(value))
	)
		return [
			{
				path,
				rule: "enum",
				expected: declaredTypeOf(schema, root),
				actual: JSON.stringify(value),
			},
		];
	if (schema.type !== undefined && !typeHolds(schema.type, value))
		return [
			{
				path,
				rule: "type",
				expected: declaredTypeOf(schema, root),
				actual: typeNameOf(value),
			},
		];
	if (Array.isArray(value) && schema.items)
		return value.flatMap((item, index) =>
			mismatchesOf(item, schema.items, root, `${path}[${index}]`),
		);
	if (!value || typeof value !== "object" || Array.isArray(value)) return [];
	const fields = value as Record<string, unknown>;
	const properties = (schema.properties ?? {}) as Record<string, unknown>;
	const required = Array.isArray(schema.required)
		? (schema.required as string[])
		: [];
	return [
		...required
			.filter((field) => !(field in fields))
			.map((field) => ({
				path: joinPath(path, field),
				rule: "required" as const,
				expected: declaredTypeOf(properties[field], root),
				actual: "missing",
			})),
		...Object.entries(properties).flatMap(([field, fieldSchema]) =>
			field in fields
				? mismatchesOf(fields[field], fieldSchema, root, joinPath(path, field))
				: [],
		),
	];
}
