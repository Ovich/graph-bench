// `gbench record <app command…>` (CLI decision 1): the agent's app run with the capture hook loaded, recording on while it
// lives. Its output, input and signals pass through; its exit code is said, gbench exiting with its own. Run by the CLI,
// the app being the agent's own process, never the instance's.
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT, type PoolGraph, type VerbAnswer } from "@graph-bench/contracts";
import { refusalAnswer } from "../lib/cli-output";
import { runnableLine } from "../lib/command-lines";
import { endsWithItsShell } from "../lib/ends-with-its-shell";
import { envFileOf } from "../lib/langgraph-configs";
import { processIsAlive } from "../lib/process-alive";
import { startsEndWithThisProcess } from "../lib/process-job";
import { isSameProcess } from "../lib/process-table";
import { treeStopLine } from "../lib/process-tree";
import { Project } from "../project";
import { type ProcessProbe, systemProbe } from "./capture-writers";
import { CAPTURE_DIR_KEY, NODE_OPTIONS_KEY, variableValue } from "./env-file";
import { forgetHookLoad, hookLoadsOf, recordOfHookLoad } from "./hook-files";
import { captureFolderOf, fileUrlOf } from "./hook-location";
import {
	composedNodeOptions,
	importFlagFor,
	withoutAnyHook,
} from "./node-options";
import { writePinnedHook } from "./pinned-hook";
import { nodeVersion, storeCaptureWordsOf } from "./store-capture-state";

/** What the app's processes inherit: the pid of the `gbench record` running them, which the hook writes in its load mark. */
const RECORD_PID_KEY = "GBENCH_RECORD_PID";

/** A hooked process left running after its `gbench record` ended: the top of what is left of the app's tree. */
export interface OutlivedApp {
	pid: number;
	record: number;
}

/** Each app tree whose `gbench record` is gone, by its top hooked process (T43); the process tree read only when one is. */
export function appsOutlivingTheirRecord(
	probe: ProcessProbe = systemProbe,
	isAlive: (pid: number) => boolean = processIsAlive,
): OutlivedApp[] {
	const marked = [...hookLoadsOf(isAlive)].flatMap(([pid, folder]) => {
		const load = recordOfHookLoad(pid, folder);
		return load !== null && !isAlive(load.record)
			? [{ pid, folder, ...load }]
			: [];
	});
	if (marked.length === 0) return [];
	// a pid named only while it is still the Node process that marked it (T55): a later one holding it, never to be killed
	const pids = marked.map(({ pid }) => pid);
	const started = probe.startedAt?.(pids) ?? new Map<number, number>();
	const commands = probe.commandLines(pids);
	const orphans = new Map(
		marked.flatMap(({ pid, folder, record, startedAt }) => {
			if (
				startedAt !== null &&
				isSameProcess(pid, startedAt, started) &&
				/\bnode(\.exe)?\b/i.test(commands.get(pid) ?? "")
			)
				return [[pid, record] as const];
			forgetHookLoad(pid, folder);
			return [];
		}),
	);
	if (orphans.size === 0) return [];
	const parents = probe.parents();
	return [...orphans]
		.filter(([pid, record]) => orphans.get(parents.get(pid) ?? 0) !== record)
		.map(([pid, record]) => ({ pid, record }));
}

/** Doctor's line for it, with the line that stops its tree: off Windows the app leads its own process group. */
export const outlivedAppLine = (
	{ pid, record }: OutlivedApp,
	isWindows = process.platform === "win32",
): string =>
	`app pid ${pid} outlived its gbench record (pid ${record}): stop it with ${treeStopLine(pid, isWindows)}`;

/** The pipe a `gbench record` of this pid listens on while it lives; the hook (capture.mjs, endsWithItsRecord) names it alike. */
export const recordLifelinePath = (pid: number): string =>
	process.platform === "win32"
		? `\\\\.\\pipe\\gbench-record-${pid}`
		: join(tmpdir(), `gbench-record-${pid}.sock`);

/** What tells that another program holds the lifeline's path: the app's servers would follow its pipe, not ours. */
const SQUATTED_CODES = new Set(["EADDRINUSE", "EACCES", "EPERM"]);

/** T96 #10: the lifeline's path is another program's: the record refused, never run with a pipe it does not hold. */
export class LifelineSquatted extends Error {}

/**
 * Listens on this record's pipe, held open until this process ends: a server of the app connects to it and exits when it
 * closes, however this process ended (T53), a second line beside the job. Why it could not, else null; throws
 * `LifelineSquatted` when another program holds its path (T96 #10).
 */
export function holdsLifelineForAppServers(
	path = recordLifelinePath(process.pid),
): Promise<string | null> {
	const squatted = (error: unknown) =>
		new LifelineSquatted(
			`the record's lifeline ${path} is held by another program (${(error as NodeJS.ErrnoException).code}): remove it, or run from another account`,
		);
	// a socket file left by an earlier record of this pid
	if (process.platform !== "win32")
		try {
			rmSync(path, { force: true });
		} catch (error) {
			return Promise.reject(squatted(error));
		}
	return new Promise((settle, refuse) => {
		const lifeline = createServer((server) => server.on("error", () => {}));
		lifeline.on("error", (error: NodeJS.ErrnoException) =>
			SQUATTED_CODES.has(error.code ?? "")
				? refuse(squatted(error))
				: settle(`no lifeline pipe: ${error.message}`),
		);
		// loopback-guard: a record's lifeline path, a named pipe or a unix socket: no interface at all
		lifeline.listen(path, () => {
			lifeline.unref();
			settle(null);
		});
	});
}

/** What `npx --package <p> gbench` (or `-c`) tells its child npx: there, the app's `npx @scope/pkg` would run `@scope/pkg` as a command. */
const OUTER_NPX_CALL = new Set(["npm_config_package", "npm_config_call"]);

/** The shell's environment without the npm exec call that started gbench (V3-8): the app's own npx reads its words afresh. */
function withoutOuterNpxCall(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	return Object.fromEntries(
		Object.entries(env).filter(
			([key]) => !OUTER_NPX_CALL.has(key.toLowerCase()),
		),
	);
}

/**
 * What the app runs with: the env file's `NODE_OPTIONS` (a server started with one in its shell ignores the file's),
 * then the shell's, each without an older hook, then ours; writing into this checkout's capture folder. The loaders
 * kept, to be said. The file is only read.
 */
function appEnvironmentOf(folder: string): {
	env: NodeJS.ProcessEnv;
	kept: string;
} {
	const {
		text,
		file,
		folder: loadersFrom,
	} = envFileOf(Project.find(process.cwd()) ?? { folder: process.cwd() });
	let nodeOptions: string;
	try {
		nodeOptions = composedNodeOptions({
			file: (text && variableValue(text, NODE_OPTIONS_KEY)) ?? "",
			shell: process.env.NODE_OPTIONS,
			loadersFrom,
			hookFlag: importFlagFor(fileUrlOf(writePinnedHook().nodeFile)),
		});
	} catch (error) {
		// T44: what the app would fail to load, said before it starts
		throw new Error(`NODE_OPTIONS in ${file}: ${(error as Error).message}`);
	}
	return {
		env: {
			...withoutOuterNpxCall(process.env),
			NODE_OPTIONS: nodeOptions,
			[CAPTURE_DIR_KEY]: captureFolderOf(folder),
			// the hook marks its load with it: doctor names an app that outlived its record (T43)
			[RECORD_PID_KEY]: String(process.pid),
		},
		kept: withoutAnyHook(nodeOptions),
	};
}

/** The instance's `record` verb, as the CLI asks it. */
type AskRecord = (
	args: string[],
	flags: Record<string, string>,
) => Promise<VerbAnswer>;

/** The line that asks the person: their yes first, then the app's command, whose own flags follow untouched. */
const recordAppLineOf = (command: readonly string[]): string =>
	`gbench record --ok '<their words>' ${runnableLine([...command])?.replace(/^gbench /, "") ?? "<your app's start command>"}`;

/** What cmd.exe acts on in a command line, `%` and `!` included: each is passed on as typed once caret-escaped. */
const CMD_META = /([()\][%!^"`<>&|;, *?])/g;

/**
 * The app's command as cmd.exe hands it on unchanged, for its run through the shell on Windows (T96): the first word
 * caret-escaped; each other word quoted for the app's own parser, then caret-escaped, twice when the first word is a
 * batch file (npm's `.cmd`), which parses its words again.
 */
export function cmdExeWords(
	command: readonly string[],
	isBatch = /\.(cmd|bat)$/i.test(
		Bun.which(command[0] ?? "") ?? command[0] ?? "",
	),
): [string, string[]] {
	const escaped = (word: string) => word.replace(CMD_META, "^$1");
	const quoted = (word: string) =>
		escaped(
			`"${word.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1")}"`,
		);
	return [
		escaped(command[0] ?? ""),
		command
			.slice(1)
			.map((word) => (isBatch ? escaped(quoted(word)) : quoted(word))),
	];
}

/** Runs the app to its end, `lifeless` saying why its servers have no lifeline; what it ended with. */
async function runApp(
	command: readonly string[],
	env: NodeJS.ProcessEnv,
	lifeless: string | null,
	started: (pid: number | undefined, unbound: string | null) => void,
	say: (line: string) => void,
): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
	const isWindows = process.platform === "win32";
	// its whole tree ends with gbench: a kill-on-close job gbench joins first on Windows, its own process group elsewhere
	const unbound = startsEndWithThisProcess();
	// a `.cmd` or `.ps1` (npm, pnpm) starts only through the shell on Windows
	const [file, words] = isWindows
		? cmdExeWords(command)
		: [command[0] ?? "", command.slice(1)];
	const app = spawn(file, words, {
		stdio: "inherit",
		env,
		shell: isWindows,
		windowsHide: true,
		detached: !isWindows,
	});
	started(app.pid, [unbound, lifeless].filter(Boolean).join("; ") || null);
	// Ctrl+C reaches the app through the console on Windows; elsewhere, and a SIGTERM anywhere, it is passed to its tree
	const passOn = (signal: NodeJS.Signals) => {
		if (isWindows) {
			if (signal !== "SIGINT") app.kill(signal);
		} else if (app.pid !== undefined) process.kill(-app.pid, signal);
	};
	for (const signal of ["SIGINT", "SIGTERM"] as const)
		process.on(signal, passOn);
	return new Promise((resolve) => {
		app.on("error", () => resolve({ code: 127, signal: null }));
		app.on("exit", (code, signal) => resolve({ code, signal }));
		// its shell killed alone (TaskStop, T55): the app ends with this process's job as it exits, a hangup said
		const unwatched = endsWithItsShell(({ pid, name }) => {
			say(
				`gbench record: its shell ${name} (pid ${pid}) is gone: the app stops with it`,
			);
			resolve({ code: null, signal: "SIGHUP" });
			passOn("SIGHUP");
		});
		if (unwatched) say(`gbench record: ${unwatched}`);
	});
}

/** The process environment as the shell gave it, never a value the build inlined. */
const runtimeEnv = (): Record<string, string | undefined> => Bun.env;

export async function recordAppAnswer(
	request: {
		folder: string;
		address: string;
		command: readonly string[];
		ok?: string;
	},
	askRecord: AskRecord,
	say: (line: string) => void,
): Promise<VerbAnswer> {
	const { address, command } = request;
	// read at run time: the npm build defines NODE_ENV in process.env as "production" (release/npm/pack.ts), which would refuse every app
	if (runtimeEnv().NODE_ENV === "production")
		return refusalAnswer(
			"record",
			address,
			"NODE_ENV is production: the bench records a development run of the app, never a production one",
			["unset NODE_ENV in this shell, then the same command"],
		);
	let launch: ReturnType<typeof appEnvironmentOf>;
	try {
		launch = appEnvironmentOf(request.folder);
	} catch (error) {
		return refusalAnswer("record", address, (error as Error).message, [
			"fix the path in that file, then the same command",
		]);
	}
	// the lifeline first: a squatted path refuses before recording is touched (T96 #10)
	let lifeless: string | null;
	try {
		lifeless = await holdsLifelineForAppServers();
	} catch (error) {
		if (!(error instanceof LifelineSquatted)) throw error;
		return refusalAnswer("record", address, error.message, [
			"free that path, then the same command",
		]);
	}
	const before = await askRecord([], {});
	const wasOn =
		(before.data as { recording?: { on?: boolean } }).recording?.on === true;
	if (!wasOn) {
		if (!request.ok?.trim())
			return refusalAnswer(
				"record",
				address,
				"recording is the person's switch: --ok '<their words>' quotes their yes",
				[recordAppLineOf(command)],
			);
		const on = await askRecord(["on"], { ok: request.ok });
		if (on.exit !== EXIT.done) return on;
	}
	const now = wasOn ? before : await askRecord([], {});
	const { recording, pool = [] } = now.data as {
		recording?: { storeIdle?: string };
		pool?: PoolGraph[];
	};
	const node = nodeVersion();
	const store = recording?.storeIdle
		? `off (${recording.storeIdle})`
		: storeCaptureWordsOf(node);
	const { env, kept } = launch;
	// T116a: on until `gbench record off`, the person's words kept with it: the app's end turns nothing off
	const ended = await runApp(
		command,
		env,
		lifeless,
		(pid, unbound) =>
			say(
				`app pid ${pid ?? "-"} · Node ${node ?? "not found"} · store capture ${store}${kept ? ` · keeps your ${kept}` : ""} · kept: ${pool.map(({ graph, kept }) => `${graph} ${kept}`).join(", ") || "no served graph"}${unbound ? ` · its tree outlives a killed record (${unbound})` : ""}`,
			),
		say,
	);
	const how =
		ended.signal !== null
			? `stopped by ${ended.signal}`
			: `exited with code ${ended.code}`;
	return {
		kind: "record",
		address,
		text: `app ${how} · recording ${wasOn ? "still on, as before" : "on until gbench record off"}`,
		data: { app: ended, recording: { on: true } },
		truncated: false,
		// what the run kept, per served graph
		next: ["gbench record"],
		exit:
			ended.signal !== null
				? EXIT.interrupted
				: ended.code === 0
					? EXIT.done
					: EXIT.failed,
	};
}
