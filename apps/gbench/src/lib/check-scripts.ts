// A project's own script (a reader or a check, node-replay §3 compare) run by the bench in a process of its own, the
// script host (`script-host.ts`): its default export on each input, bounded per input. The script may declare
// `export const nodes = ["n"] | "*"`: each input's nodes are cut to those, else to the nodes the caller asked for. What it
// answers is the caller's to read. An answer is kept for the same script on the same inputs while neither it nor a file
// beside it changed: a comparison drawn again while its judges answer runs no script again.
import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { StoreView } from "@graph-bench/contracts";
import { scriptHash } from "./script-files";
import { askHost, askHostAside, serveHost } from "./script-host";

/** The nodes a script reads: their names, or every node (`"*"`). */
export type NodesWanted = string[] | "*";

/** One input as a script receives it: the sample's nodes it reads, the case's sources, its argument. */
export interface ScriptInput {
	nodes: { node: string; output: unknown }[];
	sources: unknown;
	arg: string;
	/** What a good answer holds on this case, when there are references. */
	reference?: unknown;
	/** A whole graph's sample: its run's store, seed, changes and misses (store-capture §5, T55). */
	store?: StoreView;
}

/** What the host is handed: every node of the sample, and those the caller would read without a declaration. */
export interface ScriptInputAsked extends ScriptInput {
	wanted: NodesWanted;
}

/** How long a script may take on one input. */
export const SCRIPT_SECONDS_PER_INPUT = 10;

/** The nodes a script is given; `["*"]` read as `"*"`, every node (V1-55). */
export const nodesIn = (
	nodes: ScriptInput["nodes"],
	wanted: NodesWanted,
): ScriptInput["nodes"] =>
	wanted === "*" || wanted.includes("*")
		? nodes
		: nodes.filter((each) => wanted.includes(each.node));

/** What the host is handed to say what the script is, run on nothing. */
const PROBE = { probe: true } as const;

/** A script as loaded: whether its default export is a function, and the nodes it declares (null: none). */
export interface ScriptProbe {
	answers: boolean;
	nodes: unknown;
}

/** A loaded script, as the host holds it. */
interface Loaded {
	default: (input: ScriptInput) => unknown;
	nodes?: NodesWanted;
}

/** The host's answer to one call, as JSON: what the script is, or its default export on every input. */
async function scriptAnswer(loaded: unknown, given: unknown): Promise<string> {
	const script = loaded as Loaded;
	if (!Array.isArray(given))
		return JSON.stringify({
			answers: typeof script.default === "function",
			nodes: script.nodes ?? null,
		} satisfies ScriptProbe);
	const answers: string[] = [];
	for (const { wanted, ...input } of given as ScriptInputAsked[]) {
		const nodes = nodesIn(input.nodes, script.nodes ?? wanted);
		answers.push(
			await boundedAnswer(() => script.default({ ...input, nodes })),
		);
	}
	return `[${answers.join(",")}]`;
}

/** The script host's body, under the hidden verb. */
export const serveScripts = (folder: string, bench: number): Promise<void> =>
	serveHost(folder, bench, scriptAnswer);

const noLostNumber = (_: string, value: unknown) => {
	if (typeof value === "number" && !Number.isFinite(value))
		throw new Error(`its json holds ${value}, which JSON has no way to say`);
	return value;
};

/** An answer as JSON, or a throw where JSON would say something else: `{ json: NaN }` is no null, `{ json: undefined }` no `{}`. */
function printed(answer: unknown): string {
	const [only, ...more] =
		typeof answer === "object" && answer ? Object.entries(answer) : [];
	const [name, value] = only && !more.length ? only : [];
	const text =
		JSON.stringify(answer, name === "json" ? noLostNumber : undefined) ??
		"null";
	if (name && text === "{}") throw new Error(`its ${name} is ${typeof value}`);
	return text;
}

/** One answer as JSON, printed within its own bounds: one that can't be is that input's error alone. */
async function boundedAnswer(answer: () => unknown): Promise<string> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const given = await Promise.race([
			Promise.resolve().then(answer),
			new Promise((_, reject) => {
				timer = setTimeout(
					() => reject(new Error(`took over ${SCRIPT_SECONDS_PER_INPUT} s`)),
					SCRIPT_SECONDS_PER_INPUT * 1000,
				);
			}),
		]);
		return printed(given);
	} catch (error) {
		return JSON.stringify({ error: String(error) });
	} finally {
		clearTimeout(timer);
	}
}

/** Answers kept, by script and inputs; the oldest dropped past this many. */
const KEPT_ANSWERS = 500;
const kept = new Map<string, unknown>();

/** The script's folder as it is now: each file's name, size and time, so an edit of it or of a helper beside it is seen. */
function folderNow(file: string): string {
	const folder = dirname(file);
	return readdirSync(folder)
		.sort()
		.map((name) => {
			const stat = statSync(join(folder, name), { throwIfNoEntry: false });
			return `${name} ${stat?.size} ${stat?.mtimeMs}`;
		})
		.join("\n");
}

/** The script asked in the host, or its answer kept from before; a failure is never kept. */
function askedOnce(
	file: string,
	given: unknown,
	limitMs: number,
	self: readonly string[],
): { said: unknown } | { failed: string } {
	const input = JSON.stringify(given);
	const key = keptAs(file, input);
	if (kept.has(key)) return { said: kept.get(key) };
	return keepAnswer(key, askHost(self, file, input, limitMs));
}

const keptAs = (file: string, input: string) =>
	`${file}\n${scriptHash(file)}\n${Bun.hash(folderNow(file))}\n${Bun.hash(input)}`;

function keepAnswer(
	key: string,
	answer: { said: unknown } | { failed: string },
): { said: unknown } | { failed: string } {
	if ("failed" in answer) return answer;
	if (kept.size >= KEPT_ANSWERS)
		kept.delete(kept.keys().next().value as string);
	kept.set(key, answer.said);
	return answer;
}

const answersIn = (
	asked: { said: unknown } | { failed: string },
): { answers: unknown[] } | { failed: string } => {
	if ("failed" in asked) return { failed: `failed: ${asked.failed}` };
	return Array.isArray(asked.said)
		? { answers: asked.said }
		: { failed: "answered no JSON" };
};

/**
 * A script on many inputs, in the host (`self` runs this program again): each answer as the script gave it, a throw as
 * `{ error }`; or why none came back at all.
 */
export function runScript(
	file: string,
	inputs: readonly ScriptInputAsked[],
	self: readonly string[],
): { answers: unknown[] } | { failed: string } {
	return answersIn(
		askedOnce(
			file,
			inputs,
			(inputs.length + 1) * SCRIPT_SECONDS_PER_INPUT * 1000,
			self,
		),
	);
}

/** The same asked for the page: nothing waits on it but what asked, for `limitMs` at most. */
export async function runScriptAside(
	file: string,
	inputs: readonly ScriptInputAsked[],
	self: readonly string[],
	limitMs: number,
): Promise<{ answers: unknown[] } | { failed: string }> {
	const input = JSON.stringify(inputs);
	const key = keptAs(file, input);
	return answersIn(
		kept.has(key)
			? { said: kept.get(key) }
			: keepAnswer(key, await askHostAside(self, file, input, limitMs)),
	);
}

/** The script loaded in the host, run on nothing: what it is, or why it does not load. */
export function probeScript(
	file: string,
	self: readonly string[],
): ScriptProbe | { failed: string } {
	const asked = askedOnce(file, PROBE, SCRIPT_SECONDS_PER_INPUT * 1000, self);
	if ("failed" in asked) return { failed: `does not load: ${asked.failed}` };
	return asked.said as ScriptProbe;
}
