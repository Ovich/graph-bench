// `gbench record <app command…>` (CLI decision 1): the agent's app run with the capture hook loaded, recording on while it
// lives. Its output, input and signals pass through; its exit code is said, gbench exiting with its own. Run by the CLI,
// the app being the agent's own process, never the instance's.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { EXIT, type PoolGraph, type VerbAnswer } from "@graph-bench/contracts";
import { refusalAnswer } from "../lib/cli-output";
import { runnableLine } from "../lib/command-lines";
import { endsWithItsShell } from "../lib/ends-with-its-shell";
import { processIsAlive } from "../lib/process-alive";
import { startsEndWithThisProcess } from "../lib/process-job";
import { nodeVersion, storeCaptureWordsOf } from "../lib/store-capture-state";
import {
	type ProcessProbe,
	START_SLACK_MS,
	systemProbe,
} from "./capture-writers";
import { CAPTURE_DIR_KEY, NODE_OPTIONS_KEY, variableValue } from "./env-file";
import { forgetHookLoad, hookLoadsOf, recordOfHookLoad } from "./hook-files";
import { captureFolderOf, fileUrlOf } from "./hook-location";
import {
	importFlagFor,
	withLoadersFrom,
	withOurFlag,
	withoutAnyHook,
} from "./node-options";
import { writePinnedHook } from "./pinned-hook";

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
			const since = started.get(pid);
			if (
				startedAt !== null &&
				since !== undefined &&
				Math.abs(since - startedAt) <= START_SLACK_MS &&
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
	`app pid ${pid} outlived its gbench record (pid ${record}): stop it with ${isWindows ? `taskkill /PID ${pid} /T /F` : `kill -- -${pid}`}`;

/** The pipe a `gbench record` of this pid listens on while it lives; the hook (capture.mjs, endsWithItsRecord) names it alike. */
export const recordLifelinePath = (pid: number): string =>
	process.platform === "win32"
		? `\\\\.\\pipe\\gbench-record-${pid}`
		: join(tmpdir(), `gbench-record-${pid}.sock`);

/**
 * Listens on this record's pipe, held open until this process ends: a server of the app connects to it and exits when it
 * closes, however this process ended (T53), a second line beside the job. Why it could not, else null.
 */
function holdsLifelineForAppServers(): Promise<string | null> {
	// a socket file left by an earlier record of this pid
	if (process.platform !== "win32")
		rmSync(recordLifelinePath(process.pid), { force: true });
	return new Promise((settle) => {
		const lifeline = createServer((server) => server.on("error", () => {}));
		lifeline.on("error", (error) =>
			settle(`no lifeline pipe: ${error.message}`),
		);
		lifeline.listen(recordLifelinePath(process.pid), () => {
			lifeline.unref();
			settle(null);
		});
	});
}

/** The env file the command's folder serves with: its `langgraph.json`'s `env`, else `.env` there. */
function envFileIn(folder: string): string {
	try {
		const { env } = JSON.parse(
			readFileSync(join(folder, "langgraph.json"), "utf8"),
		) as { env?: unknown };
		if (typeof env === "string") return resolve(folder, env);
	} catch {
		// no langgraph.json here, or none that reads: the folder's own `.env`
	}
	return join(folder, ".env");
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
	const file = envFileIn(process.cwd());
	let fromFile = "";
	try {
		fromFile = existsSync(file)
			? withLoadersFrom(
					withoutAnyHook(
						variableValue(readFileSync(file, "utf8"), NODE_OPTIONS_KEY) ?? "",
					),
					process.cwd(),
				)
			: "";
	} catch (error) {
		// T44: what the app would fail to load, said before it starts
		throw new Error(`NODE_OPTIONS in ${file}: ${(error as Error).message}`);
	}
	const fromShell = withoutAnyHook(process.env.NODE_OPTIONS ?? "");
	const kept = [...new Set([fromFile, fromShell])].filter(Boolean).join(" ");
	return {
		env: {
			...process.env,
			NODE_OPTIONS: withOurFlag(
				kept,
				importFlagFor(fileUrlOf(writePinnedHook().nodeFile)),
			),
			[CAPTURE_DIR_KEY]: captureFolderOf(folder),
			// the hook marks its load with it: doctor names an app that outlived its record (T43)
			[RECORD_PID_KEY]: String(process.pid),
		},
		kept,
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

/** A word as cmd.exe passes it on whole, for the app's command run through the shell on Windows. */
const cmdWord = (word: string): string =>
	/[\s"&|<>^]/.test(word) ? `"${word.replaceAll('"', '""')}"` : word;

/** Runs the app to its end; what it ended with. */
async function runApp(
	command: readonly string[],
	env: NodeJS.ProcessEnv,
	started: (pid: number | undefined, unbound: string | null) => void,
	say: (line: string) => void,
): Promise<{ code: number | null; signal: NodeJS.Signals | null }> {
	const isWindows = process.platform === "win32";
	// its whole tree ends with gbench: a kill-on-close job gbench joins first on Windows, its own process group elsewhere
	const unbound = startsEndWithThisProcess();
	const lifeless = await holdsLifelineForAppServers();
	// a `.cmd` or `.ps1` (npm, pnpm) starts only through the shell on Windows
	const app = spawn(
		command[0] ?? "",
		isWindows ? command.slice(1).map(cmdWord) : command.slice(1),
		{
			stdio: "inherit",
			env,
			shell: isWindows,
			windowsHide: true,
			detached: !isWindows,
		},
	);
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
	const ended = await runApp(
		command,
		env,
		(pid, unbound) =>
			say(
				`app pid ${pid ?? "-"} · Node ${node ?? "not found"} · store capture ${store}${kept ? ` · keeps your ${kept}` : ""} · kept: ${pool.map(({ graph, kept }) => `${graph} ${kept}`).join(", ") || "no served graph"}${unbound ? ` · its tree outlives a killed record (${unbound})` : ""}`,
			),
		say,
	);
	if (!wasOn) await askRecord(["off"], {});
	const how =
		ended.signal !== null
			? `stopped by ${ended.signal}`
			: `exited with code ${ended.code}`;
	return {
		kind: "record",
		address,
		text: `app ${how} · recording ${wasOn ? "still on, as before" : "off again"}`,
		data: { app: ended, recording: { on: wasOn } },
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
