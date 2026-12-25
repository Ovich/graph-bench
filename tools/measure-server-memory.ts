// Where a LangGraph dev server's memory goes (store-capture T34), one server at a time, stopped by the PID it started:
//   bun tools/measure-server-memory.ts <served folder> [--port 47890] [--settle 60] [--schemas retried|parallel|once]
//     [--env NAME=VALUE]… [-- <serve command, {port} for the port>]
// Starts the command (default: the JS CLI's dev, as a version server's) and samples its process tree's working set and
// private bytes per role every 3 s from the start: to /ok, then `--settle` seconds idle; `--schemas` then reads every
// graph's `/assistants/{id}/schemas` the way it names, and samples `--settle` seconds more. One JSON line per sample,
// then the tree at the peak, per process. Windows only (its process table).
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { langGraphDevCommand } from "../apps/gbench/src/lib/langgraph-dev-command";
import { endProcessTree } from "../apps/gbench/src/lib/process-tree";

/**
 * How the schemas are read: `retried` as the replay check read them (1.5 s bound, again 0.5 s later until answered),
 * `parallel` as attaching does (every graph at once, 1.5 s, never again), `once` one read per graph, waited on.
 */
const SCHEMA_READ_MS = {
	retried: 1_500,
	parallel: 1_500,
	once: 120_000,
} as const;
const SAMPLE_EVERY_MS = 3_000;

const args = process.argv.slice(2);
const cut = args.indexOf("--");
const own = cut < 0 ? args : args.slice(0, cut);
const folder = own[0];
if (!folder || process.platform !== "win32")
	throw new Error(
		"usage (Windows): bun tools/measure-server-memory.ts <folder> [--port N] [--settle s] [--schemas retried|parallel|once] [--env NAME=VALUE]… [-- <command>]",
	);
const optionOf = (name: string) =>
	own.includes(name) ? own[own.indexOf(name) + 1] : undefined;
const port = Number(optionOf("--port") ?? 47890);
const settleMs = 1000 * Number(optionOf("--settle") ?? 60);
const schemasRead = optionOf("--schemas") as
	| keyof typeof SCHEMA_READ_MS
	| undefined;
if (schemasRead && !(schemasRead in SCHEMA_READ_MS))
	throw new Error("--schemas takes retried, parallel or once");
const environment = { ...process.env };
own.forEach((word, at) => {
	if (word !== "--env") return;
	const [name, ...value] = (own[at + 1] ?? "").split("=");
	if (name) environment[name] = value.join("=");
});
const command = (
	cut < 0
		? langGraphDevCommand("js", folder, port)
		: args.slice(cut + 1).join(" ")
).replaceAll("{port}", String(port));

interface Sampled {
	pid: number;
	parent: number;
	workingMb: number;
	privateMb: number;
	line: string;
}

/** Every process on the machine, with its memory; the tree is cut from it. */
async function processesNow(): Promise<Sampled[]> {
	const { stdout } = await promisify(execFile)(
		"powershell.exe",
		[
			"-NoProfile",
			"-NonInteractive",
			"-Command",
			"Get-CimInstance Win32_Process | ForEach-Object { ($_.ProcessId,$_.ParentProcessId,$_.WorkingSetSize,$_.PrivatePageCount,$_.CommandLine) -join [char]9 }",
		],
		{ windowsHide: true, timeout: 30_000, maxBuffer: 2 ** 26 },
	);
	return stdout
		.split(/\r?\n/)
		.filter(Boolean)
		.map((row) => {
			const [pid, parent, working, privateBytes, line = ""] = row.split("\t");
			return {
				pid: Number(pid),
				parent: Number(parent),
				workingMb: Math.round(Number(working) / 2 ** 20),
				privateMb: Math.round(Number(privateBytes) / 2 ** 20),
				line,
			};
		});
}

async function treeOf(root: number): Promise<Sampled[]> {
	const all = await processesNow();
	const inTree = new Set([root]);
	for (let size = 0; size !== inTree.size; ) {
		size = inTree.size;
		for (const { pid, parent } of all) if (inTree.has(parent)) inTree.add(pid);
	}
	return all.filter(({ pid }) => inTree.has(pid));
}

/** What a process of the tree is, from its command line. */
const roleOf = (line: string): string => {
	if (/entrypoint\.mjs/.test(line))
		return /tsx[\\/]dist[\\/]cli\.mjs/.test(line)
			? "tsx launcher"
			: "api server (graphs, workers)";
	if (/langgraph-cli|langgraphjs/.test(line)) return "cli dev";
	if (/npx|npm-cli/.test(line)) return "npx";
	return line.split(" ")[0]?.split(/[\\/]/).pop() ?? "other";
};

const started = performance.now();
const server = spawn(command, {
	cwd: folder,
	shell: true,
	env: environment,
	stdio: "ignore",
	windowsHide: true,
});
const rootPid = server.pid as number;
console.log(JSON.stringify({ started: rootPid, command, folder }));
let phase = "starting";
let peak: { workingMb: number; tree: Sampled[] } = { workingMb: 0, tree: [] };

async function sample() {
	const tree = await treeOf(rootPid);
	const workingMb = tree.reduce((sum, each) => sum + each.workingMb, 0);
	if (workingMb > peak.workingMb) peak = { workingMb, tree };
	const byRole: Record<string, number> = {};
	for (const { line, workingMb } of tree)
		byRole[roleOf(line)] = (byRole[roleOf(line)] ?? 0) + workingMb;
	console.log(
		JSON.stringify({
			s: Math.round((performance.now() - started) / 1000),
			phase,
			workingMb,
			privateMb: tree.reduce((sum, each) => sum + each.privateMb, 0),
			byRole,
		}),
	);
}

const url = `http://localhost:${port}`;
const answered = (path: string, limitMs: number) =>
	fetch(`${url}${path}`, { signal: AbortSignal.timeout(limitMs) }).then(
		(response) => response.ok,
		() => false,
	);

/** Every graph's schemas read as `how` says; each read's tries and time. */
async function readSchemas(how: keyof typeof SCHEMA_READ_MS) {
	const assistants = (await (
		await fetch(`${url}/assistants/search`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ limit: 100 }),
		})
	).json()) as { assistant_id: string; graph_id: string }[];
	const readOne = async ({
		assistant_id,
		graph_id,
	}: (typeof assistants)[number]) => {
		const at = performance.now();
		let tries = 1;
		const path = `/assistants/${assistant_id}/schemas`;
		while (!(await answered(path, SCHEMA_READ_MS[how])) && how === "retried") {
			tries++;
			await Bun.sleep(500);
		}
		console.log(
			JSON.stringify({
				schemas: graph_id,
				tries,
				ms: Math.round(performance.now() - at),
			}),
		);
	};
	if (how === "parallel") await Promise.all(assistants.map(readOne));
	else for (const each of assistants) await readOne(each);
}

const sampler = setInterval(sample, SAMPLE_EVERY_MS);
try {
	const readyBy = performance.now() + 180_000;
	while (!(await answered("/ok", 5_000))) {
		if (performance.now() > readyBy) throw new Error("no /ok within 180 s");
		await Bun.sleep(1_000);
	}
	console.log(
		JSON.stringify({
			readyS: Math.round((performance.now() - started) / 1000),
		}),
	);
	phase = "idle";
	await Bun.sleep(settleMs);
	if (schemasRead) {
		phase = `schemas ${schemasRead}`;
		await readSchemas(schemasRead);
		phase = "after schemas";
		await Bun.sleep(settleMs);
	}
} finally {
	clearInterval(sampler);
	console.log(
		JSON.stringify({
			peakMb: peak.workingMb,
			tree: peak.tree.map(({ pid, workingMb, privateMb, line }) => ({
				pid,
				workingMb,
				privateMb,
				role: roleOf(line),
			})),
		}),
	);
	console.log(
		JSON.stringify({ stopped: rootPid, ended: await endProcessTree(rootPid) }),
	);
}
