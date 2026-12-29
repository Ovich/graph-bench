// capture (capture-hook#D10, D12): `gbench capture` switches the opt-in capture hook on and off in the human's
// project, shows what it will write before it writes, and tells `doctor` what the hooks report.

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
	EXIT,
	NO_CALL_SINCE_START,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import { askLine } from "../lib/command-lines";
import { repairUnreadableFolder } from "../lib/owner-only-access";
import { type LangGraphJson, Project } from "../project";
import { Records } from "../records";
import { Versions } from "../versions";
import { appCaptureAnswer, isPythonAppFolder } from "./app-capture";
import {
	type CapturePlan,
	isCaptureNamed,
	isCaptureOn,
	namedHookBuild,
	type PlanSources,
	planOff,
	planOn,
} from "./capture-plan";
import {
	type CaptureState,
	captureDirElsewhereOf,
	captureStateOf,
	hookLoadedIn,
	olderHookWords,
} from "./capture-state";
import {
	isOkGiven,
	NOTHING_WRITTEN,
	planLines,
	whatCaptureDoes,
} from "./capture-text";
import {
	type CaptureWriter,
	captureWriterIsGone,
	hookedAppFolders,
	hookedAppRunsIn,
	hookedPidsIn,
	isHookedAppRunning,
	olderHookLine,
	type ProcessProbe,
	shortCommand,
	systemProbe,
	writerRole,
	writersOf,
	writerWords,
} from "./capture-writers";
import { askYesNo } from "./confirm";
import { variableValue } from "./env-file";
import { hookLoadsOf, recordedAppPids } from "./hook-files";
import { captureFolderOf, type PinnedHook } from "./hook-location";
import {
	hooksOfLoads,
	hooksOfServersOnPoll,
	type ServerHooks,
} from "./hooks-on-poll";
import { pinnedHookPaths, writePinnedHook } from "./pinned-hook";
import {
	findPythonEnvironment,
	type PythonEnvironment,
} from "./python-environment";
import { type RedactionResult, redactionSelfTest } from "./redaction-self-test";
import { type PortHolder, restartLines } from "./restart-lines";
import {
	storeCaptureHereOf,
	storeCaptureLine,
	withPythonStoreGap,
} from "./store-capture-state";
import { storeHookRefusal, versionHook } from "./version-hook";

export {
	appsOutlivingTheirRecord,
	type OutlivedApp,
	outlivedAppLine,
	recordAppAnswer,
} from "./app-launch";
export type { CaptureState } from "./capture-state";
export {
	captureFieldsOf,
	captureStateText,
	capturesTheStore,
	serverCaptureText,
} from "./capture-state";
export type { CaptureWriter, ProcessProbe } from "./capture-writers";
export { olderHookLine, writerWords } from "./capture-writers";
export {
	captureHookPaths,
	hookBuildWords,
	isAnotherBuildsHook,
	thisBuildsHook,
} from "./hook-files";
export type { ServerHooks } from "./hooks-on-poll";
export type { RedactionResult } from "./redaction-self-test";
export {
	isUnder,
	searchOutsideSeedHint,
	seedDeclaredIn,
	seedMissLines,
	seedResolved,
	undeclaredSearchHint,
} from "./seed-placeholders";

interface CaptureRequest {
	folder: string;
	/** The folder the command was typed in, the project's when not given. */
	from?: string;
	address: string;
	/** `on`, `off`, or nothing for the status. */
	args: string[];
	flags: Record<string, string | boolean>;
}

/** What the verb leans on that a test replaces: the terminal, the machine's variables, the hook's files, the self test. */
export interface CaptureServices {
	variables: NodeJS.ProcessEnv;
	/** A test's own user home, under which the bench keeps its folders; unset, the bench home (`GBENCH_HOME` or `~/.graph-bench`). */
	home?: string;
	/** Where this version's hook files are, written or not. */
	hookPaths: () => PinnedHook;
	/** The project's Python environment (D31), for a Python server. */
	environmentOf: (projectFolder: string) => PythonEnvironment | undefined;
	saysYes: (question: string) => Promise<boolean>;
	/** Writes this version's hook files (D19), unchanged, once. */
	installHook: () => PinnedHook;
	selfTest: (
		config: LangGraphJson,
		hook: PinnedHook,
	) => Promise<RedactionResult>;
	/** Who holds the attached local servers' ports now (named in the restart lines, never stopped); none when absent. */
	portHolders?: (folder: string) => PortHolder[];
}

const answerOf = (
	request: CaptureRequest,
	exit: VerbAnswer["exit"],
	text: string,
	data: unknown,
	next: string[],
): VerbAnswer => ({
	kind: "capture",
	address: request.address,
	text,
	data,
	truncated: false,
	next,
	exit,
});

const refusal = (
	request: CaptureRequest,
	why: string,
	next: string[],
): VerbAnswer => answerOf(request, EXIT.refused, why, { refused: why }, next);

/** `--retention <days>` as a whole number of days from 1 up, or why it is not. */
function retentionDaysGiven(
	given: string | boolean | undefined,
): number | undefined | "invalid" {
	if (given === undefined) return undefined;
	const days = typeof given === "string" ? Number(given) : Number.NaN;
	return Number.isInteger(days) && days >= 1 && days <= 3650 ? days : "invalid";
}

/** The self test in the project's own language, the Python one in the environment found for it. */
async function selfTestOf(
	config: LangGraphJson,
	hook: PinnedHook,
): Promise<RedactionResult> {
	return redactionSelfTest(
		config.language,
		hook,
		config.language === "python"
			? findPythonEnvironment(config.folder)
			: undefined,
	);
}

export function realCaptureServices(): CaptureServices {
	return {
		variables: process.env,
		hookPaths: pinnedHookPaths,
		environmentOf: findPythonEnvironment,
		saysYes: askYesNo,
		installHook: writePinnedHook,
		selfTest: selfTestOf,
		portHolders: (folder) => portHoldersOf(folder),
	};
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** The processes listening on the attached local servers' ports, each named by its command. */
function portHoldersOf(
	folder: string,
	home?: string,
	probe: ProcessProbe = systemProbe,
): PortHolder[] {
	const urls =
		Records.readFor(folder, { home }, ({ servers }) =>
			servers.list().map((server) => server.url),
		) ?? [];
	const held = urls.flatMap((url) => {
		const parsed = new URL(url);
		if (!LOOPBACK_HOSTS.has(parsed.hostname)) return [];
		const port = Number(
			parsed.port || (parsed.protocol === "https:" ? 443 : 80),
		);
		const pid = probe.listeningPid(port);
		return pid === null ? [] : [{ port, pid }];
	});
	const unique = held.filter(
		(holder, index) =>
			held.findIndex((other) => other.pid === holder.pid) === index,
	);
	const commands =
		unique.length > 0
			? probe.commandLines(unique.map((holder) => holder.pid))
			: new Map<number, string>();
	return unique.map((holder) => ({
		...holder,
		command: shortCommand(commands.get(holder.pid) ?? "") || null,
	}));
}

/** Sets the retention the human gave, and says so; a dry run sets nothing. */
function retentionLines(
	captureFolder: string,
	days: number | undefined,
	dryRun: boolean,
): string[] {
	if (days === undefined || dryRun) return [];
	Calls.captured.writeRetentionDays(captureFolder, days);
	return [`retention: ${days} days, applied when the bench starts`];
}

function sourcesFor(folder: string, services: CaptureServices): PlanSources {
	return {
		hook: services.hookPaths(),
		captureFolder: captureFolderOf(folder, services.home),
		environmentOf: services.environmentOf,
	};
}

async function onAnswer(
	request: CaptureRequest,
	services: CaptureServices,
	config: LangGraphJson,
	sources: PlanSources,
	dryRun: boolean,
): Promise<VerbAnswer> {
	if (!dryRun && services.variables.CI !== undefined)
		return refusal(
			request,
			"capture on is refused when CI is set: capture is for development servers",
			["gbench doctor"],
		);
	const plan: CapturePlan = planOn(config, sources);
	const told = [
		...whatCaptureDoes(
			sources.captureFolder,
			Calls.captured.retentionDaysOf(sources.captureFolder),
		),
		"",
		...planLines(plan, "writes"),
	];
	if (dryRun) {
		const record = await services.selfTest(config, services.installHook());
		const verdict = {
			held: "key redacted: yes",
			leaked: "key redacted: NO, the fake key is in the record",
			"not-run": `key redacted: not tested (${record.kind === "not-run" ? record.why : ""})`,
		}[record.kind];
		return answerOf(
			request,
			EXIT.done,
			[
				...told,
				"",
				"dry run, nothing written in your project. one model call carrying a fake key, as the hook stores it:",
				record.kind === "not-run" ? "" : record.record,
				verdict,
			].join("\n"),
			{ dryRun: true, redaction: record.kind },
			["gbench capture on"],
		);
	}
	if (plan.byHand)
		return answerOf(
			request,
			EXIT.done,
			told.join("\n"),
			{ written: [], byHand: plan.byHand },
			["gbench doctor"],
		);
	const said =
		isOkGiven(request.flags) ||
		(await services.saysYes(`write these ${plan.changes.length} file(s)?`));
	if (!said)
		return refusal(request, [...told, "", NOTHING_WRITTEN].join("\n"), [
			askLine("capture", "on"),
		]);
	services.installHook();
	// the bench makes the folder, with the user's inherited ACL, never the hook with a mode (D34c)
	mkdirSync(sources.captureFolder, { recursive: true });
	repairUnreadableFolder(sources.captureFolder);
	for (const change of plan.changes) change.apply();
	// an app started before the bench ever was is kept too
	if (!existsSync(join(sources.captureFolder, Versions.HOOK_SETTINGS_FILE)))
		Versions.writeHookSettings(sources.captureFolder, [request.folder]);
	return answerOf(
		request,
		EXIT.done,
		[
			"capture on:",
			...planLines(plan, "writes"),
			...restartLines(config, sources, {
				nodeOptionsNow: services.variables.NODE_OPTIONS ?? "",
				holders: services.portHolders?.(request.folder) ?? [],
			}),
			"then: gbench doctor",
		].join("\n"),
		{ on: true, written: plan.changes.map((change) => change.path) },
		["gbench doctor"],
	);
}

function offAnswer(
	request: CaptureRequest,
	config: LangGraphJson,
	sources: PlanSources,
	dryRun: boolean,
): VerbAnswer {
	const plan = planOff(config, sources);
	if (!dryRun) for (const change of plan.changes) change.apply();
	const done = plan.changes.length > 0;
	return answerOf(
		request,
		EXIT.done,
		[
			done || plan.byHand
				? dryRun
					? "capture off would:"
					: "capture off:"
				: "capture was not on here",
			...planLines(plan, "removes"),
			...(done && !dryRun
				? ["restart your server: the hook is out of its next start"]
				: []),
		].join("\n"),
		{ on: false, removed: plan.changes.map((change) => change.path) },
		["gbench doctor"],
	);
}

/**
 * The state of a server in the capture folder it is read from, only for graphs the project declares (D29); a hook still
 * writing elsewhere (a build before T15b) found by `elsewhereOf`, doctor's alone: it reads every project's folder.
 */
function serverCaptureState(
	captureFolder: string,
	project: LangGraphJson,
	served: Array<{ graph_id: string; assistant_id: string }>,
	loadMark: ServerLoadMark,
	elsewhereOf?: typeof captureDirElsewhereOf,
	restartAt?: RestartAt,
): CaptureState {
	const own = served.filter((graph) =>
		project.graphs.some((declared) => declared.id === graph.graph_id),
	);
	if (own.length === 0) return { kind: "off" };
	const state = captureStateOf(
		captureFolder,
		project.folder,
		own.map((graph) => graph.assistant_id),
	);
	const elsewhere = elsewhereOf?.(captureFolder, project.folder);
	const restart = restartAt && restartLineOf(project, restartAt);
	// the hook writes its file at a server's first graph call: before it, its load mark says it is on (V3-2c: the env
	// file naming the capture says only that it is set)
	return {
		...(state.kind === "off"
			? beforeFirstCall(project, loadMark, restart)
			: withRestart(state, restart)),
		...(elsewhere ? { elsewhere } : {}),
	};
}

/** Where a server listens and where its restart line is run from: the line `cd`s to the project when they differ. */
interface RestartAt {
	serverUrl: string;
	from: string;
}

/** V3-9: the one line that restarts a server on this build's hook: the record line the brief and doctor serve it with. */
function restartLineOf(project: LangGraphJson, at: RestartAt): string {
	// a bare address (`doctor --url localhost:2024`) is no URL to parse
	const port = Number(/:(\d+)\/?$/.exec(at.serverUrl)?.[1]) || undefined;
	return servedRecordedLine(
		project.language,
		Project.startCommand(project, at.from, port),
	);
}

const withRestart = (
	state: CaptureState,
	restart: string | undefined,
): CaptureState =>
	state.olderHook && restart
		? { ...state, olderHook: { ...state.olderHook, restart } }
		: state;

/**
 * What a server's own process left of the hook (`Capture.hooksOfServers`): the hook folder whose load mark it left, null
 * when its process was seen with none, undefined when its process can't be seen (no local listener found).
 */
type ServerLoadMark = string | null | undefined;

const PROCESS_NOT_SEEN = "this server's process can't be seen";
const RESTART_WITH_VARIABLES = "restart it with the hook's variables set";

/**
 * V3-2c: a server with no capture file yet. Its load mark says on; with capture set and none, a Node hook of a build
 * that marks at load was never loaded; a Python hook marks at its first call when the env file sets the folder (`langgraph
 * dev --no-reload` reads it after the interpreter started), and a 0.2.x hook never marks: neither can be told.
 */
function beforeFirstCall(
	project: LangGraphJson,
	loadMark: ServerLoadMark,
	restart: string | undefined,
): CaptureState {
	if (typeof loadMark === "string") return { kind: "loaded" };
	if (!isCaptureNamed(project)) return { kind: "off" };
	if (namedHookBuild(project) === "older")
		return { kind: "cant-tell", reason: olderHookWords(restart) };
	if (loadMark === undefined)
		return { kind: "cant-tell", reason: PROCESS_NOT_SEEN };
	return project.language === "js"
		? { kind: "not-loaded" }
		: {
				kind: "cant-tell",
				reason: `${NO_CALL_SINCE_START}, and this server may not have loaded the hook: ${RESTART_WITH_VARIABLES}`,
			};
}

/**
 * T87: a server's serve line in record form where the store capture can work (a JS server, a Node that loads the hook):
 * only a server `gbench record` starts loads it. `cd '<folder>'; ` stays first. The brief's and doctor's one line (T125).
 */
function servedRecordedLine(language: string, serve: string): string {
	return language === "js" && storeCaptureLine() === "store capture: on"
		? serve.replace(/^((?:cd (?:'[^']*'|\S+); )?)/, "$1gbench record -- ")
		: serve;
}

const servedGraphIds = (folder: string, home?: string): string[] =>
	Records.readFor(folder, { home }, ({ graphs }) =>
		graphs.list().map((graph) => graph.graphId),
	) ?? [];

export const Capture = {
	/** A variable's value as an env file sets it. */
	variableValue,
	/** `store capture: on`, or `off (why)`: the brief's, doctor's and `--dry-run`'s line (CLI decision 13). */
	storeCaptureLine,
	/** The store capture line with what no hook takes here: the project's Python graphs, or its app of Python alone. */
	withPythonStoreGap: (
		line: string,
		folder: string,
		config: LangGraphJson | null | undefined,
	): string =>
		withPythonStoreGap(
			line,
			config?.graphs ?? [],
			!config && Project.isApp(folder) && isPythonAppFolder(folder),
		),
	servedRecordedLine,
	/** The one store capture line of the brief, doctor and the page (T126): on where a server here loads the hook, or an
	 * app a `gbench record` runs writes this capture folder, on any build's hook (T132); off otherwise (V1-39). */
	storeCaptureHereOf: (
		isServerHooked: boolean,
		captureFolder: string,
	): string =>
		storeCaptureHereOf(isServerHooked || isHookedAppRunning(captureFolder)),
	/** This build's hooks written to the home, as the instance does at its start: their paths. */
	installHook: writePinnedHook,
	/** The store hook a version server loads (store-capture §5): written now, its `NODE_OPTIONS` merged. */
	versionHook,
	/** Why a server of the project at a folder can't load the store hook: replays would read an empty store. */
	storeHookRefusal,
	/** T116a: whether a hooked process writes this capture folder now: one that wrote a file, or a `gbench record`'s app,
	 * each still the process that began it (T117b). */
	hookedAppRunning: (captureFolder: string): boolean =>
		isHookedAppRunning(captureFolder),
	/** The project's folder in each checkout such a process runs in now: every checkout's hook writes one folder. */
	hookedAppFolders: (captureFolder: string, project: string): string[] =>
		hookedAppFolders(captureFolder, project),
	/** Whether one runs in this folder's own checkout. */
	hookedAppRunsIn,
	/** The live processes of the app a `gbench record` of this folder's project runs, by their load marks (T84). */
	recordedAppPids: (folder: string, home?: string): number[] =>
		recordedAppPids(captureFolderOf(folder, home)),
	/** The `capture` verb: its status, `on`, `off`, `--dry-run`, `--retention`. */
	async answer(
		request: CaptureRequest,
		services: CaptureServices,
	): Promise<VerbAnswer> {
		const [mode, ...extra] = request.args;
		if (
			(mode !== undefined && mode !== "on" && mode !== "off") ||
			extra.length > 0
		)
			return refusal(
				request,
				`capture takes on or off, not ${request.args.join(" ")}`,
				["gbench capture --help"],
			);
		const days = retentionDaysGiven(request.flags.retention);
		if (days === "invalid")
			return refusal(
				request,
				"--retention takes a whole number of days, 1 or more",
				["gbench capture --retention 7"],
			);
		const config = Project.find(request.folder, {
			from: request.from ?? request.folder,
			served: servedGraphIds(request.folder, services.home),
		});
		const several = config ? [] : Project.several(request.folder);
		if (several.length)
			return refusal(
				request,
				`several servers here, none attached: ${several.join(", ")}; run it in one's folder, or attach it first`,
				["gbench attach <url>"],
			);
		// app-project#1261: no langgraph.json, the app's own process is captured
		if (!config) return await appCaptureAnswer({ ...request, mode }, services);
		const dryRun = request.flags["dry-run"] === true;
		const sources = sourcesFor(request.folder, services);
		const retention = retentionLines(sources.captureFolder, days, dryRun);
		if (mode === "off")
			return withLines(offAnswer(request, config, sources, dryRun), retention);
		if (mode === undefined && !dryRun) {
			const on = isCaptureOn(config, sources);
			return answerOf(
				request,
				EXIT.done,
				[
					`capture: ${on ? "on" : "off"} (${config.language}, ${config.configFile})`,
					`records: ${sources.captureFolder}`,
					// a retention just given is said once, as set (V1-42)
					...(retention.length
						? retention
						: [
								`retention: ${Calls.captured.retentionDaysOf(sources.captureFolder)} days`,
							]),
				].join("\n"),
				{ on, captureFolder: sources.captureFolder },
				[on ? "gbench doctor" : "gbench capture on"],
			);
		}
		return withLines(
			await onAnswer(request, services, config, sources, dryRun),
			retention,
		);
	},

	/**
	 * doctor's capture state of one server (D12, D29): read only for a server that serves a graph of this folder's
	 * `langgraph.json`; another project's server, wherever it listens, is not this folder's and reads `off`.
	 */
	stateOf(
		folder: string,
		project: LangGraphJson,
		served: Array<{ graph_id: string; assistant_id: string }>,
		home?: string,
		loadMark?: ServerLoadMark,
		serverUrl?: string,
	): CaptureState {
		return serverCaptureState(
			captureFolderOf(folder, home),
			project,
			served,
			loadMark,
			captureDirElsewhereOf,
			serverUrl ? { serverUrl, from: folder } : undefined,
		);
	},

	/** The intake's `isGone`: a capture file's process not running, or its pid reused (T67b). */
	writerIsGone: (pid: number, file: string) => captureWriterIsGone(pid, file),

	/** doctor's capture writers: each live process writing a capture file, and the attached server it belongs to. */
	writers(
		folder: string,
		serverUrls: string[],
		home?: string,
		probe?: ProcessProbe,
	): CaptureWriter[] {
		const captureFolder = captureFolderOf(folder, home);
		return writersOf(hookedPidsIn(captureFolder, probe), serverUrls, probe).map(
			(writer) => {
				// each day's file starts with the process's status so far
				const loaded = hookLoadedIn(
					Calls.captured.filesByPid(captureFolder).get(writer.pid)?.at(-1) ??
						"",
				);
				return loaded ? { ...writer, loaded } : writer;
			},
		);
	},

	/** T103: each live app of the project hooked by another build's hook than this bench's, said with what to do. */
	olderHookLines(captureFolder: string): string[] {
		const files = Calls.captured.filesByPid(captureFolder);
		return hookedPidsIn(captureFolder).flatMap((pid) =>
			olderHookLine(pid, hookLoadedIn(files.get(pid)?.at(-1) ?? "")?.hook),
		);
	},

	/**
	 * The hook each attached server's process loaded, by the server's URL: the hook folder's name, from the mark a hook
	 * leaves as it loads, before any graph call (T39); null for a server whose process was seen with none, a server whose
	 * process can't be seen absent (V3-2c).
	 */
	hooksOfServers(serverUrls: string[], probe?: ProcessProbe): ServerHooks {
		return hooksOfLoads(hookLoadsOf(), serverUrls, probe);
	},

	/** The same for a page's poll (P-1): the process probe read once per change, then at most every two seconds, unblocking. */
	hooksOfServersOnPoll,

	/** The same, read from a capture folder an instance's records name (purge's "left" lines). */
	writersIn(
		captureFolder: string,
		serverUrls: string[],
		probe?: ProcessProbe,
	): CaptureWriter[] {
		return writersOf(hookedPidsIn(captureFolder, probe), serverUrls, probe);
	},

	writerWords,

	writerRole,

	/**
	 * Whether the hook is off now for a graph (field-019#D3): only `off` is asked, which does not depend on which
	 * assistant a call came from, so the graph id stands for it.
	 */
	isOffFor(
		records: { project: { folder: string; captureFolder: string } },
		graphId: string,
	): boolean {
		return Capture.stateOfGraphs(records, (id) => id, [graphId]).kind === "off";
	},

	/** The state of the server serving `graphIds`, in the folder an instance's records name: off without a `langgraph.json`. */
	stateOfGraphs(
		records: { project: { folder: string; captureFolder: string } },
		assistantOf: (graphId: string) => string | undefined,
		graphIds: string[],
		loadMark?: ServerLoadMark,
		serverUrl?: string,
	): CaptureState {
		const config = Project.find(records.project.folder, { served: graphIds });
		if (!config) return { kind: "off" };
		const served = graphIds.flatMap((graphId) => {
			const assistantId = assistantOf(graphId);
			return assistantId
				? [{ graph_id: graphId, assistant_id: assistantId }]
				: [];
		});
		return serverCaptureState(
			records.project.captureFolder,
			config,
			served,
			loadMark,
			undefined,
			serverUrl ? { serverUrl, from: records.project.folder } : undefined,
		);
	},

	/** doctor's `key redacted` (D12): the hook's own redaction run on a fake key, in the project's language. */
	async redactionOf(config: LangGraphJson): Promise<RedactionResult> {
		return selfTestOf(config, writePinnedHook());
	},
};

const withLines = (answer: VerbAnswer, lines: string[]): VerbAnswer =>
	lines.length === 0
		? answer
		: { ...answer, text: [answer.text, ...lines].join("\n") };
