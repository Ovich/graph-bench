// A project's own script (a reader or a check, node-replay §3 compare) run by the bench in a process of its own: its
// default export on each input, bounded per input. The script may declare `export const nodes = ["n"] | "*"`: each input's
// nodes are cut to those, else to the nodes the caller asked for. What it answers is the caller's to read. A process
// costs half a second on a busy machine, so an answer is kept for the same script on the same inputs while neither it nor
// a file beside it changed: a comparison drawn again while its judges answer runs no script again.
import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

/** The nodes a script reads: their names, or every node (`"*"`). */
export type NodesWanted = string[] | "*";

/** One input as a script receives it: the sample's nodes it reads, the case's sources, its argument. */
export interface ScriptInput {
	nodes: { node: string; output: unknown }[];
	sources: unknown;
	arg: string;
	/** What a good answer holds on this case, when there are references. */
	reference?: unknown;
}

/** What the child is handed: every node of the sample, and those the caller would read without a declaration. */
export interface ScriptInputAsked extends ScriptInput {
	wanted: NodesWanted;
}

/** How long a script may take on one input. */
export const SCRIPT_SECONDS_PER_INPUT = 10;

/** The hidden verb the bench runs a project's script under, in its own process. */
export const SCRIPT_VERB = "__script";

export const nodesIn = (
	nodes: ScriptInput["nodes"],
	wanted: NodesWanted,
): ScriptInput["nodes"] =>
	wanted === "*" ? nodes : nodes.filter((each) => wanted.includes(each.node));

/** What the child is handed to say what the script is, run on nothing. */
const PROBE = { probe: true } as const;

/** A script as loaded: whether its default export is a function, and the nodes it declares (null: none). */
export interface ScriptProbe {
	answers: boolean;
	nodes: unknown;
}

/** The child's body: the file's default export on every input of stdin, the answers as JSON on stdout. */
export async function serveScript(file: string): Promise<void> {
	const given = JSON.parse(await new Response(Bun.stdin.stream()).text()) as
		| ScriptInputAsked[]
		| typeof PROBE;
	const script = (await import(pathToFileURL(file).href)) as {
		default: (input: ScriptInput) => unknown;
		nodes?: NodesWanted;
	};
	if (!Array.isArray(given)) {
		const probed: ScriptProbe = {
			answers: typeof script.default === "function",
			nodes: script.nodes ?? null,
		};
		process.stdout.write(JSON.stringify(probed));
		return;
	}
	const inputs = given;
	const answers: unknown[] = [];
	for (const { wanted, ...input } of inputs) {
		const nodes = nodesIn(input.nodes, script.nodes ?? wanted);
		answers.push(
			await boundedAnswer(() => script.default({ ...input, nodes })),
		);
	}
	process.stdout.write(JSON.stringify(answers));
}

async function boundedAnswer(answer: () => unknown): Promise<unknown> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		return await Promise.race([
			Promise.resolve().then(answer),
			new Promise((_, reject) => {
				timer = setTimeout(
					() => reject(new Error(`took over ${SCRIPT_SECONDS_PER_INPUT} s`)),
					SCRIPT_SECONDS_PER_INPUT * 1000,
				);
			}),
		]);
	} catch (error) {
		return { error: String(error) };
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

/** The child run on `given`, or its answer kept from before; a failure is never kept. */
function spawnedOnce<T>(
	file: string,
	given: unknown,
	run: (input: string) => T | { failed: string },
): T | { failed: string } {
	const input = JSON.stringify(given);
	const key = `${file}\n${Bun.hash(folderNow(file))}\n${Bun.hash(input)}`;
	if (kept.has(key)) return kept.get(key) as T;
	const answer = run(input);
	if (typeof answer === "object" && answer && "failed" in answer) return answer;
	if (kept.size >= KEPT_ANSWERS)
		kept.delete(kept.keys().next().value as string);
	kept.set(key, answer);
	return answer;
}

/**
 * A script on many inputs, in its own process (`self` runs this program again): each answer as the script gave it, a throw
 * as `{ error }`; or why none came back at all.
 */
export function runScript(
	file: string,
	inputs: readonly ScriptInputAsked[],
	self: readonly string[],
): { answers: unknown[] } | { failed: string } {
	return spawnedOnce(file, inputs, (input) =>
		runChild(file, input, inputs.length, self),
	);
}

function runChild(
	file: string,
	input: string,
	count: number,
	self: readonly string[],
): { answers: unknown[] } | { failed: string } {
	const ran = spawnSync(
		self[0] as string,
		[...self.slice(1), SCRIPT_VERB, file],
		{
			input,
			encoding: "utf8",
			timeout: (count + 1) * SCRIPT_SECONDS_PER_INPUT * 1000,
			windowsHide: true,
			maxBuffer: 64 * 1024 * 1024,
		},
	);
	if (ran.status !== 0)
		return {
			failed: `failed: ${(ran.stderr || ran.error?.message || "no answer").trim().split("\n")[0]}`,
		};
	try {
		return { answers: JSON.parse(ran.stdout) as unknown[] };
	} catch {
		return { failed: "answered no JSON" };
	}
}

/** The script loaded in its own process, run on nothing: what it is, or why it does not load. */
export function probeScript(
	file: string,
	self: readonly string[],
): ScriptProbe | { failed: string } {
	return spawnedOnce(file, PROBE, (input) => probeChild(file, input, self));
}

function probeChild(
	file: string,
	input: string,
	self: readonly string[],
): ScriptProbe | { failed: string } {
	const ran = spawnSync(
		self[0] as string,
		[...self.slice(1), SCRIPT_VERB, file],
		{
			input,
			encoding: "utf8",
			timeout: SCRIPT_SECONDS_PER_INPUT * 1000,
			windowsHide: true,
		},
	);
	if (ran.status !== 0)
		return {
			failed: `does not load: ${(ran.stderr || ran.error?.message || "no answer").trim().split("\n")[0]}`,
		};
	try {
		return JSON.parse(ran.stdout) as ScriptProbe;
	} catch {
		return { failed: "does not load: answered no JSON" };
	}
}
