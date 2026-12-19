// A project's own script (a reader or a check, node-replay §3 compare) run by the bench in a process of its own: its
// default export on each input, bounded per input. The script may declare `export const nodes = ["n"] | "*"`: each input's
// nodes are cut to those, else to the nodes the caller asked for. What it answers is the caller's to read.
import { spawnSync } from "node:child_process";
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

/**
 * A script on many inputs, in its own process (`self` runs this program again): each answer as the script gave it, a throw
 * as `{ error }`; or why none came back at all.
 */
export function runScript(
	file: string,
	inputs: readonly ScriptInputAsked[],
	self: readonly string[],
): { answers: unknown[] } | { failed: string } {
	const ran = spawnSync(
		self[0] as string,
		[...self.slice(1), SCRIPT_VERB, file],
		{
			input: JSON.stringify(inputs),
			encoding: "utf8",
			timeout: (inputs.length + 1) * SCRIPT_SECONDS_PER_INPUT * 1000,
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
	const ran = spawnSync(
		self[0] as string,
		[...self.slice(1), SCRIPT_VERB, file],
		{
			input: JSON.stringify(PROBE),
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
