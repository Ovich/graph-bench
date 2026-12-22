// A graph's input schema read for a first input (D16, D40 (8), fixes#D7): its `$ref`s followed, an example built from its
// defaults, or a skeleton of its required fields for the agent to fill.
import {
	AgentServer,
	type GraphSchemas,
	type ServerConnection,
} from "@graph-bench/langgraph";
import { gbenchLine } from "../lib/command-lines";
import type { Records } from "../records";
import type { AttachedServers } from "./attached-servers";
import { RECORDED_INPUTS_SCAN, SCHEMA_DEPTH_MOST } from "./consts";

/** What reading a graph's schemas needs of discovery. */
type GraphConnections = Pick<AttachedServers, "connectionOf" | "assistantOf">;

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
	items?: JsonSchema;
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
	// T85: fields none of which gives a value (a JS Annotation state) build no example: `{}` runs nothing; the skeleton names them
	const isEmpty =
		Object.keys(full.properties).length > 0 &&
		Object.keys(built.value ?? {}).length === 0;
	return built.found && !isEmpty ? built.value : undefined;
}

/** What the agent writes into a messages state's first message (fixes#D7). */
const MESSAGE_PLACEHOLDER = "<write the message>";

/** What the agent writes into a required string field `name` (fixes#D7). */
const fieldPlaceholder = (name: string): string => `<${name}>`;

/**
 * Where an input still holds a skeleton's placeholder (first-release#D29), as a path (`messages[0].content`), else
 * undefined: a string equal to the message placeholder, or to `<k>` under its own key `k`; never a looser pattern.
 */
export function placeholderPathOf(
	input: unknown,
	path = "",
	key?: string,
): string | undefined {
	if (typeof input === "string")
		return input === MESSAGE_PLACEHOLDER ||
			(key !== undefined && input === fieldPlaceholder(key))
			? path || "the input"
			: undefined;
	if (Array.isArray(input)) {
		for (const [at, each] of input.entries()) {
			const found = placeholderPathOf(each, `${path}[${at}]`);
			if (found !== undefined) return found;
		}
		return undefined;
	}
	if (input === null || typeof input !== "object") return undefined;
	for (const [name, each] of Object.entries(input)) {
		const found = placeholderPathOf(
			each,
			path ? `${path}.${name}` : name,
			name,
		);
		if (found !== undefined) return found;
	}
	return undefined;
}

/** A typed placeholder for a required field the agent fills. */
function placeholderOf(name: string, schema: JsonSchema): unknown {
	const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
	switch (type) {
		case "number":
		case "integer":
			return 0;
		case "boolean":
			return false;
		case "array":
			return [];
		case "object":
			return {};
		default:
			return fieldPlaceholder(name);
	}
}

/** A messages state (fixes#D7): an input field `messages` that is an array of message objects. */
function isMessagesField(name: string, schema: JsonSchema): boolean {
	const type = Array.isArray(schema.type) ? schema.type : [schema.type];
	return (
		name === "messages" &&
		(type.includes("array") || schema.items !== undefined)
	);
}

/** A minimal input for the agent to fill (fixes#D7): a messages state's one user message, else each required field typed. */
export interface InputSkeleton {
	skeleton: Record<string, unknown>;
	required: string[];
}

/** Whether the input schema is a messages state (fixes#D23): a field `messages`, an array of message objects. */
export function hasMessagesField(schema: unknown): boolean {
	const root = (schema ?? {}) as JsonSchema;
	const messages = resolved(root, root, 0).properties?.messages;
	return (
		messages !== undefined &&
		isMessagesField("messages", resolved(messages, root, 1))
	);
}

/** An example a messages state can run (fixes#D23): one carrying at least one message. */
function carriesMessage(example: unknown): boolean {
	const messages = (example as { messages?: unknown } | null)?.messages;
	return Array.isArray(messages) && messages.length > 0;
}

export function inputSkeletonOf(schema: unknown): InputSkeleton {
	const root = (schema ?? {}) as JsonSchema;
	const full = resolved(root, root, 0);
	const properties = full.properties ?? {};
	const required = full.required ?? [];
	const skeleton: Record<string, unknown> = {};
	for (const name of required) {
		const property = resolved(properties[name] ?? {}, root, 1);
		skeleton[name] = isMessagesField(name, property)
			? [{ role: "user", content: MESSAGE_PLACEHOLDER }]
			: placeholderOf(name, property);
	}
	// fixes#D23: a messages state starts from one message, `messages` required or not
	if (hasMessagesField(schema) && !("messages" in skeleton))
		skeleton.messages = [{ role: "user", content: MESSAGE_PLACEHOLDER }];
	// T71: a state with no field required and no messages: each of its fields typed, for the agent to keep or drop
	else if (!required.length)
		for (const [name, property] of Object.entries(properties))
			skeleton[name] = placeholderOf(name, resolved(property, root, 1));
	return { skeleton, required };
}

export async function assistantFor(
	discovery: GraphConnections,
	graphId: string,
): Promise<{ connection: ServerConnection; assistantId: string } | undefined> {
	const server = discovery.connectionOf(graphId);
	if (!server) return undefined;
	const remembered = discovery.assistantOf(graphId);
	if (remembered) return { connection: server, assistantId: remembered };
	const served = await AgentServer.graphs(server);
	const graph = served.find((each) => each.graph_id === graphId);
	return graph
		? { connection: server, assistantId: graph.assistant_id }
		: undefined;
}

/** `/assistants/{id}/schemas`, live. */
export async function schemas(
	discovery: GraphConnections,
	graphId: string,
): Promise<GraphSchemas | undefined> {
	const found = await assistantFor(discovery, graphId);
	return found
		? AgentServer.schemas(found.connection, found.assistantId)
		: undefined;
}

/** A graph's first input (D16): the newest a recorded run took, else one built from `/schemas`; none when a required field has no default. */
export type InputExample =
	| { found: true; value: unknown; schema?: unknown }
	| { found: false; schema: unknown };

/** The newest input a kept run took: its row's, else its invocation's as the hook kept it (T71: a seeded or app run). */
function keptInputOf(
	records: Pick<Records, "runs" | "entries">,
	graphId: string,
): { value: unknown } | undefined {
	for (const run of records.runs.list({
		graphId,
		limit: RECORDED_INPUTS_SCAN,
	})) {
		const input = run.input ?? records.entries.ofRun(run.runId)?.input;
		if (input !== undefined && input !== null) return { value: input };
	}
	return undefined;
}

export async function inputExample(
	discovery: GraphConnections,
	records: Pick<Records, "runs" | "entries">,
	graphId: string,
): Promise<InputExample> {
	const recorded = keptInputOf(records, graphId);
	const read = await schemas(discovery, graphId).catch(() => undefined);
	if (recorded)
		return { found: true, value: recorded.value, schema: read?.input_schema };
	const built = exampleFromSchema(read?.input_schema);
	// fixes#D23: a messages state whose example carries no message is not buildable
	const unbuildable =
		built === undefined ||
		(hasMessagesField(read?.input_schema) && !carriesMessage(built));
	return unbuildable
		? { found: false, schema: read?.input_schema }
		: { found: true, value: built, schema: read?.input_schema };
}

/**
 * A graph's first run as a `next:` line (fixes#D7, D10): `--input '@example'` only when the example is buildable,
 * else the skeleton's verb.
 */
export async function firstRunLine(
	discovery: GraphConnections,
	records: Pick<Records, "runs" | "entries">,
	graphId: string,
): Promise<string> {
	const example = await inputExample(discovery, records, graphId);
	const line = example.found
		? gbenchLine("run", graphId, "--input", "@example")
		: gbenchLine("show", graphId, "--input-example");
	firstRunLinesSeen.set(graphId, line);
	return line;
}

/** The last first-run line found per graph, so the read API answers without asking the server (fixes#D7, v2-F4). */
const firstRunLinesSeen = new Map<string, string>();

/**
 * A graph's first-run line as last found by the brief, attach or show, read without the network (fixes#D7, v2-F4):
 * a recorded input makes `'@example'` buildable; never found yet, the skeleton's verb, which always runs.
 */
export function knownFirstRunLine(
	records: Pick<Records, "runs">,
	graphId: string,
): string {
	const recorded = records.runs.hasRecordedInput(graphId, RECORDED_INPUTS_SCAN);
	return recorded
		? gbenchLine("run", graphId, "--input", "@example")
		: (firstRunLinesSeen.get(graphId) ??
				gbenchLine("show", graphId, "--input-example"));
}
