// The folder's instance (grounding §3, #D19, #D26): started detached, joined when it runs, stopped by `--stop`.
// Hides the port, the record, the secret and the server; callers see `Instance` and `serveInstance` (the detached child's body).

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, parse } from "node:path";
import {
	EXIT,
	type InstancePing,
	type InvokeLine,
	type InvokeOutputLine,
	type StepLine,
	VERB_LINES,
	type VerbAnswer,
	type VerbLine,
	type VerbName,
	type VerbRequest,
} from "@graph-bench/contracts";
import { CacheReading } from "../cache/reading";
import {
	Calls,
	type RootClosing,
	type RootEnd,
	type SeededRoot,
} from "../calls";
import { Capture } from "../capture";
import {
	Cost,
	carrySpend,
	recountSeededRuns,
	startKeepingDollars,
} from "../cost";
import { AUTH_ENV, Discovery } from "../discovery";
import { Experiment } from "../experiment";
import { waitUntil } from "../lib/bounded-wait";
import { homeHubUrlOf } from "../lib/home-hub";
import { logToInstance } from "../lib/instance-log";
import { repairUnreadableFolder } from "../lib/owner-only-access";
import { processIsAlive } from "../lib/process-alive";
import {
	keepFault,
	keepProcessAlive,
	type ProcessFault,
} from "../lib/process-fault";
import { processTable } from "../lib/process-table";
import { commandLineOf, endProcessTree } from "../lib/process-tree";
import { checkoutOf, mainFolderOf } from "../lib/repository";
import { isCompiled, selfCommand } from "../lib/self-command";
import { goesOn } from "../lib/verb-table";
import { GBENCH_VERSION } from "../lib/version";
import { PageThread } from "../page";
import { Project } from "../project";
import { Recording } from "../recording";
import {
	type CapturedCallCreation,
	type GatheredCheckouts,
	Records,
	RecordsTooNew,
} from "../records";
import { Runs } from "../runs";
import { Versions } from "../versions";
import {
	answerOfBusy,
	endUnansweringInstance,
	InstanceBusy,
	InstanceSending,
	InstanceUpgrading,
	isBenchProcess,
	liveInstancePid,
	PreviousInstanceWontStop,
	type UnansweringStop,
} from "./busy-instance";
import { Checkouts, type CheckoutUse } from "./checkouts";
import {
	INSTANCE_BUSY_WAIT_MS,
	INSTANCE_REQUEST_TIMEOUT_MS,
	INSTANCE_START_LIMIT_MS,
	INSTANCE_STOP_LIMIT_MS,
	INSTANCE_UPGRADE_WAIT_MS,
	INSTANCE_WAITS_LIMIT_MS,
	KEEP_HOOK_SETTINGS_EVERY_MS,
	OWN_PID_RECORDED_WITHIN_MS,
	START_LOCK_STALE_MS,
	VERB_BOUND_DEFAULT_S,
	VERB_BOUND_MAX_S,
	VERB_HOLD_MARGIN_S,
	WORK_HOLD_MS,
} from "./consts";
import { isAct } from "./control-api";
import { freePortFrom, hashedPort, portIsFree } from "./folder-port";
import { exitWithinBound } from "./instance-exit";
import {
	benchHomeFolder,
	busyWithOf,
	canonicalFolder,
	type InstanceRecord,
	lastCheckoutOf,
	projectFolderOf,
	readInstanceRecord,
	releaseStartLock,
	startFaultOf,
	stoppedRecordOf,
	takeStartLock,
	type UpgradeAtWork,
	upgradeAtWork,
	writeBusyWith,
	writeInstanceRecord,
	writeStartFault,
} from "./instance-record";
import { compareVersions, InstanceTooNew, sameBuild } from "./instance-version";
import { startJudgeWatch } from "./judge-watch";
import { type InstanceLifetime, Lifetime } from "./lifetime";
import {
	type StopAnswer,
	type StopAsked,
	serveMachinery,
} from "./machinery-server";
import { startNowWatch } from "./now-watch";
import { moveLabsAside } from "./recorded-files";
import { startServerWatch } from "./server-watch";
import { dropUnusedOnDisk } from "./unused-on-disk";
import { upgradeLines } from "./upgrade-words";
import type { InstanceContext } from "./verb-routes";

/** The hidden verb the detached child runs. */
export const SERVE_VERB = "__serve-instance";

async function instanceAnswers(record: InstanceRecord): Promise<boolean> {
	return (await pingOf(record)) !== null;
}

/** The instance's ping when it answers as this folder's, else null; the hub lists projects with it (index#1242 B2). */
export async function pingOf(
	record: InstanceRecord,
	/** A busy instance's lag: a wait for one answers as late as the wait's bound (T38). */
	timeoutMs = INSTANCE_REQUEST_TIMEOUT_MS,
): Promise<InstancePing | null> {
	try {
		const response = await fetch(
			`${commandsAddressOf(record)}/_instance/ping`,
			{
				headers: { authorization: `Bearer ${record.secret}` },
				signal: AbortSignal.timeout(timeoutMs),
			},
		);
		if (!response.ok) return null;
		const ping = (await response.json()) as InstancePing;
		// its secret answered: the recorded process, whatever name the folder it opened in place goes by
		return ping.folder === record.folder || ping.pid === record.pid
			? ping
			: null;
	} catch {
		return null;
	}
}

/** Where a command is answered: the machinery's own port, never behind a reading of the page's (page-apart#D11). */
const commandsAddressOf = ({ port, commandsPort }: InstanceRecord): string =>
	`http://127.0.0.1:${commandsPort ?? port}`;

/** The bench's page: a plain, stable address, the same on every start unless its port was held (index#1242 A). */
export function pageUrlOf(record: Pick<InstanceRecord, "port">): string {
	return `http://localhost:${record.port}/`;
}

function spawnDetached(canonical: string, checkout: string): number {
	return spawnSelf([SERVE_VERB, canonical, checkout]);
}

/** The hidden verb of the step between a command and what it starts: it prints the pid and ends. */
export const LAUNCH_VERB = "__launch";

/**
 * This program again, detached and hidden, with `verbArgs` (the instance's serve verb, or the hub's, index#1242 B2); its
 * pid. Windows ends a shell with every process below it, found parent by parent (Git Bash's `timeout`, `taskkill /T`):
 * started through a step that has ended, the instance is below none, whatever becomes of the command that started it.
 */
export function spawnSelf(verbArgs: string[]): number {
	if (process.platform !== "win32") return launchSelf(verbArgs);
	const [command, ...args] = selfCommand();
	const step = spawnSync(
		command as string,
		[...args, LAUNCH_VERB, ...verbArgs],
		{
			encoding: "utf8",
			windowsHide: true,
		},
	);
	const pid = Number(step.stdout);
	if (!pid) throw new Error(`the instance did not start: ${step.stderr}`);
	return pid;
}

/** The start itself, from the step or, elsewhere than Windows, from the command. */
export function launchSelf(verbArgs: string[]): number {
	const [command, ...args] = selfCommand();
	mkdirSync(benchHomeFolder(), { recursive: true });
	const child = spawn(command as string, [...args, ...verbArgs], {
		// Run from source, Bun bundles the embedded page with asset URLs relative from the page's folder to the working
		// folder: a project folder elsewhere gives `/../../<folder>/chunk-*.js`, which no route serves, and the page stays
		// blank (T9). From the drive's root the URL is only `..`s, which the browser folds to `/chunk-*.js`. The served
		// folder is the argument, never the working folder; the compiled binary embeds its assets either way.
		// Compiled, it runs in `~/.graph-bench`, never the project's folder: nothing a project holds (a `bunfig.toml`, a
		// `.env`) is near the process that holds the key, even if a build left Bun's autoload on (SECURITY.md).
		cwd: isCompiled() ? benchHomeFolder() : parse(Bun.main).root,
		detached: true,
		stdio: "ignore",
		windowsHide: true,
	});
	child.unref();
	if (child.pid === undefined) throw new Error("the instance did not start");
	return child.pid;
}

interface RunningInstance {
	record: InstanceRecord;
	started: boolean;
	/** The folder's port, when another program held it and the instance started on the next free one (v3-F10). */
	takenPort?: number;
	/** The older version this CLI stopped before starting its own (graph-bench-connect#D9). */
	replacedVersion?: string;
	/** The checkouts' records this start gathered into the project's (T15b). */
	gathered?: GatheredCheckouts;
}

/** How often a command looks again while another replaces the instance. */
const REPLACING_RETRY_MS = 250;
/** P-2: how long after a start the project's calls are read ahead: its own intake and the first brief go first. */
const READ_AHEAD_AFTER_START_MS = 3_000;

/** Before 0.1.1 the ping carried no version: such an instance is older than any CLI that reads it. */
const VERSION_BEFORE_PING_CARRIED_IT = "0.1.0";

/** How long a busy instance is waited for now: its bound, within what is left until `waitsEndAt`. */
const busyWaitLeft = (waitsEndAt: number) =>
	Math.max(1, Math.min(INSTANCE_BUSY_WAIT_MS, waitsEndAt - performance.now()));

/** How long another gbench's start is waited for now (T115b): its bound, within what is left until `waitsEndAt`. */
const startWaitLeft = (waitsEndAt: number) =>
	Math.max(
		1,
		Math.min(INSTANCE_START_LIMIT_MS, waitsEndAt - performance.now()),
	);

/** How long a bench upgrading its records is waited for now (UP-1), in a command whose other waits end at `waitsEndAt`. */
const upgradeWaitLeft = (waitsEndAt: number) =>
	waitsEndAt -
	INSTANCE_WAITS_LIMIT_MS +
	INSTANCE_UPGRADE_WAIT_MS -
	performance.now();

const isBenchOf = (folder: string, pid: number, since: number): boolean =>
	isBenchProcess(
		processTable([pid]).find((row) => row.pid === pid),
		{ folder, since },
		SERVE_VERB,
	);

/** The recorded bench while its port is not open yet, its records being opened (UP-3): never stopped, nor a second one
 * started beside it; an earlier build upgrades them without a word. */
const openingPidOf = (record: InstanceRecord): number | null =>
	record.pid !== null &&
	processIsAlive(record.pid) &&
	portIsFree(record.port) &&
	isBenchOf(record.folder, record.pid, Date.parse(record.startedAt ?? ""))
		? record.pid
		: null;

/** Waits for the upgrade this folder's bench is making: true once it is over, false when it makes none. */
async function upgradeWaited(
	canonical: string,
	waitsEndAt: number,
): Promise<boolean> {
	const upgrade = upgradeAtWork(canonical);
	if (!upgrade) return false;
	// killed as it upgraded, its pid another program's since: no bench is at work
	if (!isBenchOf(canonical, upgrade.pid, upgrade.since)) {
		writeBusyWith(canonical, null);
		return false;
	}
	while (upgradeAtWork(canonical)?.pid === upgrade.pid) {
		if (upgradeWaitLeft(waitsEndAt) <= 0) throw new InstanceUpgrading(upgrade);
		await Bun.sleep(UPGRADE_LOOK_MS);
	}
	return true;
}
const UPGRADE_LOOK_MS = 100;

/**
 * The folder's instance, of this CLI's version (graph-bench-connect#D9, #D21): equal joins; an older instance is
 * stopped as `--stop` does and this CLI's started; a newer one throws `InstanceTooNew`. One that lives and does not
 * answer is busy, not absent: waited for, with no start lock taken, then judged as any other. Every wait ends by
 * `waitsEndAt`, the one deadline of the command (T38).
 */
async function runningInstance(
	folder: string,
	waitsEndAt = performance.now() + INSTANCE_WAITS_LIMIT_MS,
): Promise<RunningInstance> {
	const canonical = projectFolderOf(folder);
	const record = readInstanceRecord(canonical);
	if (record === null || record.pid === null)
		return runningOrStarted(folder, waitsEndAt);
	let ping = await pingOf(record);
	if (ping === null) {
		const livePid = liveInstancePid(record);
		if (livePid === null) return runningOrStarted(folder, waitsEndAt);
		ping = await answerOfBusy(
			record,
			livePid,
			pingOf,
			busyWaitLeft(waitsEndAt),
		);
		// its process ended meanwhile: what runs now is read afresh
		if (ping === null) return runningInstance(folder, waitsEndAt);
	}
	const instanceVersion = ping.version ?? VERSION_BEFORE_PING_CARRIED_IT;
	const order = compareVersions(GBENCH_VERSION, instanceVersion);
	if (order < 0) throw new InstanceTooNew(instanceVersion, GBENCH_VERSION);
	// fix-group-config-show: a dev CLI never joins an instance started from another source build
	if (order === 0 && sameBuild(process.env.GBENCH_BUILD, ping.build))
		return { record, started: false };
	// one command replaces it; the others, and one that comes to it late, read afresh what runs
	if (!takeStartLock(canonical, START_LOCK_STALE_MS)) {
		if (performance.now() > waitsEndAt)
			throw new InstanceBusy(
				record.pid,
				record.port,
				busyWithOf(canonical, record.pid),
			);
		await Bun.sleep(REPLACING_RETRY_MS);
		return runningInstance(folder, waitsEndAt);
	}
	try {
		if (readInstanceRecord(canonical)?.pid === record.pid) {
			const stopped = await stop(folder, { isReplacing: true });
			if (stopped.kind === "sending") throw new InstanceSending(stopped.for);
			const replacedVersion =
				order === 0 ? `build ${ping.build ?? "unknown"}` : instanceVersion;
			// IS-2: asked, then ended by its tree, it still runs: that one process named, never a broken bench
			if (stopped.kind === "not-ended")
				throw new PreviousInstanceWontStop(
					stopped.pid,
					order === 0 ? replacedVersion : `version ${instanceVersion}`,
					stopped.reason,
				);
			const started = await startHoldingLock(canonical, folder, waitsEndAt);
			// T151b: said by this command, and an Activity row for the page, whoever ran it
			Records.sayInActivity(
				Records.recordsFolderOf(canonical),
				restartedLineOf(replacedVersion),
			);
			return { ...started, replacedVersion };
		}
	} finally {
		releaseStartLock(canonical);
	}
	return runningInstance(folder, waitsEndAt);
}

/** A recorded instance that was stopped (pid null) is not pinged: a foreign program on its port may hold the ping to its timeout (v3-F10). */
async function recordedRunning(
	record: InstanceRecord | null,
): Promise<InstanceRecord | null> {
	if (record === null || record.pid === null) return null;
	return (await instanceAnswers(record)) ? record : null;
}

/** The folder's instance, started when none answers (grounding#D26). */
async function runningOrStarted(
	folder: string,
	waitsEndAt: number,
): Promise<RunningInstance> {
	const canonical = projectFolderOf(folder);
	const running = await recordedRunning(readInstanceRecord(canonical));
	if (running) return { record: running, started: false };
	if (await upgradeWaited(canonical, waitsEndAt))
		return runningInstance(folder, waitsEndAt);
	if (!takeStartLock(canonical, START_LOCK_STALE_MS)) {
		// Another gbench is starting this folder's instance: join it once it answers (grounding#D26), within the
		// command's one deadline (T38); not answering by then, it is busy, even before its process is recorded (T115b)
		await waitedOrBusy(
			canonical,
			waitUntil(
				async () => {
					if (upgradeAtWork(canonical)) return true;
					const starting = readInstanceRecord(canonical);
					return starting !== null && (await instanceAnswers(starting));
				},
				startWaitLeft(waitsEndAt),
				"the instance another gbench is starting",
			),
			{ isJoining: true },
		);
		if (upgradeAtWork(canonical)) return runningInstance(folder, waitsEndAt);
		return {
			record: readInstanceRecord(canonical) as InstanceRecord,
			started: false,
		};
	}
	try {
		return await startHoldingLock(canonical, folder, waitsEndAt);
	} finally {
		releaseStartLock(canonical);
	}
}

/**
 * A wait for this folder's instance to answer, run out while its process lives: busy, the same line run again, never a
 * broken bench told to `--stop` the person's running capture (T102).
 */
async function waitedOrBusy(
	canonical: string,
	waiting: Promise<void>,
	{ isJoining = false }: { isJoining?: boolean } = {},
): Promise<void> {
	try {
		await waiting;
	} catch (error) {
		const upgrade = upgradeAtWork(canonical);
		if (upgrade) throw new InstanceUpgrading(upgrade);
		const record = readInstanceRecord(canonical);
		if (record?.pid != null && processIsAlive(record.pid))
			throw new InstanceBusy(
				record.pid,
				record.port,
				busyWithOf(canonical, record.pid),
			);
		// T115b, T117c: another gbench's start, its process not recorded yet (or not even its record): busy, the same
		// line joins it, never broken
		if (isJoining && (record === null || record.pid === null))
			throw new InstanceBusy(null, record?.port ?? null);
		throw error;
	}
}

/** `folder` is the checkout's the command runs in, the first the instance serves. */
async function startHoldingLock(
	canonical: string,
	folder: string,
	waitsEndAt: number,
): Promise<RunningInstance> {
	const recorded = readInstanceRecord(canonical);
	const running = await recordedRunning(recorded);
	if (running) return { record: running, started: false };
	const livePid =
		liveInstancePid(recorded) ?? (recorded && openingPidOf(recorded));
	if (
		recorded &&
		livePid !== null &&
		(await answerOfBusy(recorded, livePid, pingOf, busyWaitLeft(waitsEndAt)))
	)
		return { record: recorded, started: false };
	// records of a newer gbench refuse the start now, by their class, never after the start's wait (V2-15)
	Records.readFor(canonical, {}, () => {});
	// None runs (never started, stopped, or a stale pid): start on the recorded port, else the folder's, else the next free.
	const preferredPort =
		recorded?.port ?? hashedPort(canonical, benchHomeFolder());
	const port = freePortFrom(preferredPort);
	// T15b: a bench an earlier build runs on one of this project's checkouts' records is replaced, as an older one here is
	for (const { folder: earlier, pid } of Records.earlierBenchesOf(canonical)) {
		const replaced = readInstanceRecord(earlier);
		if (replaced?.pid === pid)
			await stopRecorded(replaced, earlier, { isReplacing: true });
	}
	const sharedRoot = Project.sharedRootOf(canonical);
	if (sharedRoot)
		Records.tellSharedRootHome(
			canonical,
			{},
			sharedRoot,
			homeHubUrlOf(benchHomeFolder()),
		);
	// the records earlier builds kept per checkout gathered into the project's first, copied whole before any moves; at
	// the root of several servers (the index opening its earlier shared home) none: each server is a project (T68c)
	const gathered =
		Project.several(canonical).length > 1
			? undefined
			: Records.gatherCheckouts(
					canonical,
					{ clock: () => new Date() },
					carrySpend,
					Recording.retireCaptureFolder,
					Versions.dropVersionsFolder,
				);
	// T63: the homes a person loses nothing with go, said once by whoever reads this one next
	Records.dropEmptyHomes(canonical, {}, Versions.dropVersionsFolder);
	const isUpgrading = Records.pendingUpgrade(canonical) !== undefined;
	const checkout = canonicalFolder(folder);
	const record: InstanceRecord = {
		folder: canonical,
		repository: checkoutOf(checkout)?.main,
		checkout,
		port,
		secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString(
			"base64url",
		),
		pid: null,
		startedAt: null,
	};
	writeInstanceRecord(record);
	record.pid = spawnDetached(canonical, checkout);
	record.startedAt = new Date().toISOString();
	writeInstanceRecord(record);
	const started = record.pid;
	await waitedOrBusy(
		canonical,
		waitUntil(
			async () => {
				if (await instanceAnswers(record)) return true;
				// it ended before it answered: said with its last words, never after the whole wait
				if (!processIsAlive(started)) throw startFaultOf(canonical, started);
				return false;
			},
			// T117c: its own start gets its whole bound, as INSTANCE_REACH_LIMIT_MS budgets it after the waits and a stop;
			// alive past it, busy (T102)
			isUpgrading
				? Math.max(UPGRADE_SAID_WITHIN_MS, upgradeWaitLeft(waitsEndAt))
				: INSTANCE_START_LIMIT_MS,
			`the instance on port ${port}`,
		),
	);
	return {
		// it has said since where commands go
		record: readInstanceRecord(canonical) ?? record,
		started: true,
		...(gathered ? { gathered } : {}),
		takenPort: port === preferredPort ? undefined : preferredPort,
	};
}

/** By when an instance started on older records says it upgrades them. */
const UPGRADE_SAID_WITHIN_MS = 5_000;

/** The line that says an older instance was replaced (graph-bench-connect#D9). */
const restartedLineOf = (replacedVersion: string) =>
	`restarted this folder's instance (was ${replacedVersion})`;

/** The line that says a start, and a taken port when the instance moved (see-graph#D11, v3-F10). */
function startedLine(running: RunningInstance): string {
	if (running.replacedVersion !== undefined)
		return `${restartedLineOf(running.replacedVersion)}; the page: ${pageUrlOf(running.record)}`;
	const moved =
		running.takenPort === undefined
			? ""
			: ` (port ${running.takenPort} was taken by another program)`;
	return `bench started on 127.0.0.1:${running.record.port}${moved}; the page: ${pageUrlOf(running.record)}`;
}

/** T15b: the earlier benches a gather waits on; one done is said by whoever reads next, never here (T56). */
const notGatheredLines = ({ gathered }: RunningInstance): string[] =>
	gathered && "waitingOn" in gathered
		? [
				`records of ${gathered.waitingOn.map(({ folder, pid }) => `${folder} (its bench, pid ${pid}, still runs)`).join(", ")} not gathered into this project yet: still at work, they were left running; start this one again once they are done`,
			]
		: [];

async function startOrJoin(
	folder: string,
	/** The command's one deadline for its waits (T38); a test gives a short one. */
	waitsEndAt?: number,
): Promise<{
	port: number;
	/** The page's plain address (index#1242 A). */
	url: string;
	started: boolean;
	/** Set when an older instance was replaced: the line that says so, said first (graph-bench-connect#D9). */
	restarted?: string;
	/** Set when the folder's port was taken and the instance moved: the line that says so (v3-F10). */
	portMoved?: string;
	/** Says the checkouts' records a busy bench of their own keeps from being gathered; empty for none. */
	notGathered: string[];
}> {
	const running = await runningInstance(folder, waitsEndAt);
	return {
		port: running.record.port,
		url: pageUrlOf(running.record),
		started: running.started,
		restarted:
			running.replacedVersion === undefined
				? undefined
				: restartedLineOf(running.replacedVersion),
		portMoved:
			running.takenPort === undefined
				? undefined
				: `port ${running.takenPort} was taken by another program: the bench moved to ${running.record.port}`,
		notGathered: notGatheredLines(running),
	};
}

/** How long the CLI holds a verb's request: the verb's bound, plus a margin (see-graph#D11, #D20). */
function verbHoldMs(request: VerbRequest): number {
	// its work has limits of its own, and goes on though this line is cut off: the same line joins it again
	if (request.verb === "judge") return 2 * VERB_BOUND_DEFAULT_S * 1000;
	if (goesOn(request.verb)) return WORK_HOLD_MS;
	const asked = Number(request.flags.for);
	const boundSeconds =
		Number.isFinite(asked) && asked > 0
			? Math.min(asked, VERB_BOUND_MAX_S)
			: VERB_BOUND_DEFAULT_S;
	return (boundSeconds + VERB_HOLD_MARGIN_S) * 1000;
}

/** Records from a newer gbench refuse every verb, exit 2 (see-graph#D10); checked before the instance starts on them. */
function recordsRefusal(
	folder: string,
	verb: VerbName | "instance" = "instance",
): VerbAnswer | null {
	try {
		Records.readFor(canonicalFolder(folder), {}, () => {});
		return null;
	} catch (error) {
		if (!(error instanceof RecordsTooNew)) throw error;
		return {
			kind: verb,
			address: "gbench://",
			data: { refused: error.message },
			truncated: false,
			next: [],
			text: error.message,
			exit: EXIT.refused,
		};
	}
}

/**
 * The answer, each line said before it written to stderr as it comes: a paid send's are read before it ends. The
 * answer's first line, said already (`try`'s head), is not printed twice where a person sees both streams (V1-4); read
 * by a script or an agent, the answer stays whole on stdout (V1-59).
 */
export async function answerIn(
	response: Response,
	isOneScreen = Boolean(process.stdout.isTTY && process.stderr.isTTY),
): Promise<VerbAnswer> {
	let held = "";
	const said = new Set<string>();
	const decoder = new TextDecoder();
	for await (const chunk of response.body as ReadableStream<Uint8Array>) {
		held += decoder.decode(chunk, { stream: true });
		const lines = held.split("\n");
		held = lines.pop() ?? "";
		for (const text of lines) {
			const line = JSON.parse(text) as VerbLine;
			if ("answer" in line) {
				const [first = "", ...rest] = line.answer.text.split("\n");
				return isOneScreen && said.has(first)
					? { ...line.answer, text: rest.join("\n") }
					: line.answer;
			}
			said.add(line.say);
			process.stderr.write(`${line.say}\n`);
		}
	}
	throw new Error("the bench ended before it answered: run gbench, then look");
}

/** Whether the folder's bench is up, none started. */
const isUp = (folder: string): boolean => {
	const record = readInstanceRecord(projectFolderOf(folder));
	return record !== null && liveInstancePid(record) !== null;
};

/** A verb of the bench that is up, of this very version; undefined when none is: who asks on its own never brings one back. */
async function callIfUp(
	folder: string,
	verb: VerbName,
	request: VerbRequest,
): Promise<VerbAnswer | undefined> {
	const record = readInstanceRecord(projectFolderOf(folder));
	return record && (await pingOf(record))?.version === GBENCH_VERSION
		? asked(record, verb, request)
		: undefined;
}

async function asked(
	record: InstanceRecord,
	verb: VerbName,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const response = await fetch(
		`${commandsAddressOf(record)}/_instance/verb/${verb}`,
		{
			method: "POST",
			headers: {
				authorization: `Bearer ${record.secret}`,
				"content-type": "application/json",
				accept: VERB_LINES,
			},
			body: JSON.stringify(request),
			signal: AbortSignal.timeout(verbHoldMs(request)),
		},
	);
	if (!response.ok)
		throw new Error(
			`the instance on port ${record.port} refused ${verb} (${response.status}): run gbench --stop, then gbench`,
		);
	return answerIn(response);
}

/** A verb through the control API (see-graph#D11): starts the instance when none runs, and says so in one line. */
async function call(
	folder: string,
	verb: VerbName,
	request: VerbRequest,
): Promise<VerbAnswer> {
	const refusal = recordsRefusal(folder, verb);
	if (refusal) return refusal;
	const running = await runningInstance(folder);
	const { record } = running;
	const answer = await asked(record, verb, request);
	// UP-2: the first answer after an upgrade says what it did, whichever command started the bench; never a judging
	// agent's, whose words end with it (UP-4)
	const upgraded =
		verb === "judge"
			? undefined
			: Records.takeSaidByAnyAnswer(Records.recordsFolderOf(record.folder));
	const saidFirst = [
		...(running.started
			? [startedLine(running), ...notGatheredLines(running)]
			: []),
		...(upgraded ? [upgraded] : []),
	];
	return saidFirst.length
		? { ...answer, text: [...saidFirst, answer.text].join("\n") }
		: answer;
}

/** What `gbench --stop` did: asked the instance to stop, ended its process when it no longer answered, or neither. */
export type StopOutcome = (
	| { kind: "none" }
	| { kind: "stopped" }
	/** This checkout's use ended; the bench stays up for the others. */
	| { kind: "in-use"; by: CheckoutUse[] }
	/** A replacement only: the work a stop would cut, and the checkouts it is for. */
	| { kind: "sending"; for: string[] }
	/** It is opening its records, upgrading them when it says so (UP-3): left to finish. */
	| { kind: "opening"; pid: number; upgrade?: UpgradeAtWork }
	| UnansweringStop
) & {
	/** How many version servers it ended itself, their bench killed before it could. */
	serversEnded?: number;
};

/**
 * Asks the instance to stop until its process has ended: silence is not an end, a busy one is silent too and still
 * writes. Not ended when it says why it stays, or still runs at the limit.
 */
async function endedWhenAsked(
	record: InstanceRecord,
	asked: StopAsked,
): Promise<{ ended: boolean; answer?: StopAnswer }> {
	const { pid } = record;
	const deadline = performance.now() + INSTANCE_STOP_LIMIT_MS;
	let answer: StopAnswer | undefined;
	do {
		answer = await fetch(`${commandsAddressOf(record)}/_instance/stop`, {
			method: "POST",
			headers: {
				authorization: `Bearer ${record.secret}`,
				"content-type": "application/json",
			},
			body: JSON.stringify(asked),
			signal: AbortSignal.timeout(INSTANCE_REQUEST_TIMEOUT_MS),
		})
			.then((response) => response.json() as Promise<StopAnswer>)
			.catch(() => undefined);
		if (answer?.usedBy?.length) return { ended: false, answer };
		await Bun.sleep(STOP_RETRY_MS);
		// a record with no pid: its silence is all there is to go by
		if (pid === null ? !(await instanceAnswers(record)) : !processIsAlive(pid))
			return { ended: true };
	} while (performance.now() < deadline);
	return { ended: false, ...(answer ? { answer } : {}) };
}
const STOP_RETRY_MS = 100;

/** `isReplacing`: a silent one that lives is asked and waited for, never ended by force, its sends being in flight. */
async function stop(
	folder: string,
	options: { isReplacing?: boolean } = {},
): Promise<StopOutcome> {
	const canonical = projectFolderOf(folder);
	const record = readInstanceRecord(canonical);
	const outcome: StopOutcome = record
		? await stopRecorded(record, canonical, {
				...options,
				checkout: canonicalFolder(folder),
			})
		: { kind: "none" };
	// the bench that replaces one ends them as it starts
	const isLeftToUs =
		!options.isReplacing &&
		(outcome.kind === "none" || outcome.kind === "ended");
	const serversEnded = isLeftToUs ? await endServersOfKilled(canonical) : 0;
	return serversEnded ? { ...outcome, serversEnded } : outcome;
}

/** SH-4: a killed bench ends none of its version servers, and a stop starts no bench that would: it ends them, how many. */
async function endServersOfKilled(canonical: string): Promise<number> {
	if (recordsRefusal(canonical)) return 0;
	const left = Records.readFor(canonical, {}, ({ versions }) =>
		versions
			.list()
			.flatMap(({ pid }) => (pid && processIsAlive(pid) ? [pid] : [])),
	);
	if (!left?.length) return 0;
	const records = Records.open(canonical, { clock: () => new Date() });
	try {
		await Versions.endServersLeft(records);
	} finally {
		records.close();
	}
	return left.filter((pid) => !processIsAlive(pid)).length;
}

/** The instance `record` names stopped: asked, or its own recorded process ended when it lives on its port silent. */
async function stopRecorded(
	record: InstanceRecord,
	canonical: string,
	options: { isReplacing?: boolean; checkout?: string },
): Promise<StopOutcome> {
	if (
		(options.isReplacing && liveInstancePid(record) !== null) ||
		(await instanceAnswers(record)) ||
		(await answersOnceFree(record))
	) {
		const { ended, answer } = await endedWhenAsked(
			record,
			options.isReplacing || !options.checkout
				? { isReplacing: true }
				: { checkout: options.checkout },
		);
		if (answer?.usedBy?.length) return { kind: "in-use", by: answer.usedBy };
		if (!ended && answer?.sending?.length)
			return { kind: "sending", for: answer.sending };
		if (!ended && record.pid === null)
			throw new Error("gave up waiting for the instance to stop");
		// IS-1: the one a newer build replaces, still up at the limit (a version server's restart loop held it), is ended
		// by its tree once its command line proves it is this folder's bench; the replacement then goes on
		if (!ended && record.pid !== null && options.isReplacing)
			return endedByForce(record, record.pid, canonical);
		if (!ended && record.pid !== null)
			return {
				kind: "not-ended",
				pid: record.pid,
				reason: `it still runs ${INSTANCE_STOP_LIMIT_MS / 1000} s after being asked to stop`,
			};
		writeInstanceRecord(stoppedRecordOf(record));
		return { kind: "stopped" };
	}
	// Alive on its port but silent (a busy instance, field-019#D18): the bench ends its own recorded process.
	const livePid = liveInstancePid(record);
	if (livePid === null) {
		const pid = openingPidOf(record);
		if (pid !== null)
			return { kind: "opening", pid, upgrade: upgradeAtWork(canonical) };
		writeInstanceRecord(stoppedRecordOf(record));
		return { kind: "none" };
	}
	return endedByForce(record, livePid, canonical);
}

/** The recorded instance's tree ended, only while `pid` is still this folder's bench; its record then says stopped. */
async function endedByForce(
	record: InstanceRecord,
	pid: number,
	canonical: string,
): Promise<UnansweringStop> {
	const outcome = await endUnansweringInstance(pid, canonical, SERVE_VERB, {
		commandLineOf,
		endProcessTree,
	});
	if (outcome.kind === "ended") writeInstanceRecord(stoppedRecordOf(record));
	return outcome;
}

/** A busy one may be sending for another checkout: waited for before it is ended by force. */
async function answersOnceFree(record: InstanceRecord): Promise<boolean> {
	const livePid = liveInstancePid(record);
	if (livePid === null) return false;
	return answerOfBusy(record, livePid, pingOf, INSTANCE_BUSY_WAIT_MS).then(
		(ping) => ping !== null,
		() => false,
	);
}

/** How the folder's instance stands, as doctor says it: answering (in how long), busy (alive on its port, silent), or not running. */
export type InstanceStanding =
	| {
			port: number;
			state: "running";
			pid: number;
			answeredMs: number;
			authHeader: boolean;
			fault?: string;
	  }
	| { port: number; state: "busy"; pid: number; busyWith?: string }
	| { port: number; state: "upgrading"; upgrade: UpgradeAtWork }
	| { port: number; state: "not-running"; stoppedIdle?: true };

/** Never starts one: what doctor reports. */
async function read(folder: string): Promise<InstanceStanding | null> {
	const record = readInstanceRecord(projectFolderOf(folder));
	if (!record) return null;
	const askedAt = performance.now();
	const ping = await pingOf(record);
	if (ping)
		return {
			port: record.port,
			state: "running",
			pid: ping.pid,
			answeredMs: performance.now() - askedAt,
			authHeader: ping.authHeader,
			...(ping.fault ? { fault: ping.fault } : {}),
		};
	const upgrade = upgradeAtWork(record.folder);
	if (upgrade) return { port: record.port, state: "upgrading", upgrade };
	const pid = liveInstancePid(record);
	if (pid === null)
		return {
			port: record.port,
			state: "not-running",
			...(record.stoppedIdle ? { stoppedIdle: true } : {}),
		};
	const busyWith = busyWithOf(record.folder, pid);
	return {
		port: record.port,
		state: "busy",
		pid,
		...(busyWith ? { busyWith } : {}),
	};
}

export const Instance = {
	startOrJoin,
	call,
	callIfUp,
	isUp,
	isAct,
	stop: (folder: string) => stop(folder),
	read,
	recordsRefusal,
	/** The folder that holds the bench's `projects/`, its instance records and its notes (`~/.graph-bench`). */
	home: benchHomeFolder,
	lastCheckoutOf,
	/** Whether a bench was ever started for this folder, in this checkout or another: its instance record is kept. */
	wasStartedIn: (folder: string): boolean => {
		try {
			const here = canonicalFolder(folder);
			return [here, mainFolderOf(here)].some(
				(each) => readInstanceRecord(each) !== null,
			);
		} catch {
			return false;
		}
	},
};
export { bareBriefData } from "./bare-brief-data";
export {
	InstanceBusy,
	InstanceSending,
	InstanceUpgrading,
	liveInstancePid,
	notEndedWords,
} from "./busy-instance";
export { INSTANCE_REACH_LIMIT_MS } from "./consts";
export { projectFolderOf, upgradeWords } from "./instance-record";
export { compareVersions, InstanceTooNew, sameBuild } from "./instance-version";
export { stopAnswerOf } from "./stop-answer";
export { goesAt } from "./unused-on-disk";
export { verbFailureAnswer } from "./verb-failure-answer";

/** The detached child's body: serve the project's page on its recorded port until stopped, for the checkout that starts it first. */
export async function serveInstance(
	canonical: string,
	startedFrom: string,
): Promise<void> {
	const record = readInstanceRecord(canonical);
	if (!record) throw new Error(`no instance record for ${canonical}`);
	keepProcessAlive();
	const upgrade = Records.pendingUpgrade(canonical);
	// said beside its record until it answers: a command it keeps waiting says what for
	writeBusyWith(
		canonical,
		upgrade ? { schemas: upgrade } : "starting: reading its records",
	);
	// what it was busy with never outlives it
	process.on("exit", () => writeBusyWith(canonical, null));
	try {
		// said by whoever starts it: a copy that cannot be made refuses the start, nothing changed
		const upgradeCopy = Records.copyBeforeUpgrade(canonical);
		const listening = serveStarted(canonical, startedFrom, record);
		if (upgrade && upgradeCopy)
			for (const line of upgradeLines(upgradeCopy, upgrade))
				Records.sayOnce(dirname(upgradeCopy.path), line, "any answer");
		await listening;
		writeBusyWith(canonical, null);
	} catch (error) {
		// a start it could not make is said to whoever waits on it (V2-15)
		writeStartFault(canonical, error);
		process.exit(1);
	}
}

/** The instance's start past its busy line: its records opened, its watches and its page served; settled once its
 * address answers, nothing asked there answered before all this is done. */
function serveStarted(
	canonical: string,
	startedFrom: string,
	record: InstanceRecord,
): Promise<void> {
	Capture.installHook();
	const clock = () => new Date();
	const verbContext: InstanceContext = {
		folder: canonical,
		clock,
		authHeader: process.env[AUTH_ENV] || undefined,
		pageUrl: pageUrlOf(record),
		records: Records.open(canonical, { clock }),
		holdFor: (work) => lifetime.holdFor(work),
	};
	// what a killed bench left as under way is not
	verbContext.records.now.clear();
	// the blocks upgrade cleared the rows (recording-storage#1241), kept in its copy: their lab folders are kept beside it
	if (verbContext.records.clearedBeforeBlocks)
		moveLabsAside(verbContext.records);
	void Versions.endServersLeft(verbContext.records);
	dropUnusedOnDisk(verbContext);
	recountSeededRuns(verbContext.records);
	verbContext.records.saySeedsFromReadsOnce();
	verbContext.records.recordings.start();
	let stopping = false;
	const stopServing = async () => {
		if (stopping) return;
		stopping = true;
		lifetime.stop();
		judges.stop();
		nowWatch.stop();
		dollarsKept.stop();
		intake.stop();
		verbContext.records.recordings.stop();
		// GUI-3: the version servers it started end with it, never left serving; IS-1: their trees first, none started
		// again by a line mid-loop, and the process gone within its bound whatever the rest does
		await exitWithinBound({
			endServers: () => Versions.endServersForInstanceStop(verbContext.records),
			tidy: async () => {
				for (const records of Records.inEveryPlace(verbContext.records))
					await Versions.stop({ records, folder: canonical }, "all");
				machinery.stop(true);
				// last: held, the address says the bench is still there
				await (await pageStarting).stop();
			},
			exit: () => process.exit(0),
		});
	};
	// graph-bench-connect#D3: unused, the instance stops itself, its pid cleared as `gbench --stop` does (§5)
	const lifetime = Lifetime.start(verbContext, {
		serversAttached: () =>
			checkouts
				.contexts()
				.some((each) => !Discovery.open(each.records, each).isEmpty()),
		// with no experiment running, a version's server is a run's of the person's own
		keptServers: {
			areUp: () =>
				Versions.isKeepingServers(verbContext.records) &&
				verbContext.records.experiments.running() !== undefined,
			areInUse: () =>
				Experiment.isAtWork(verbContext.records) ||
				Versions.isRunOnServers(verbContext.records),
			stop: () => void Versions.stopServersUnused(verbContext.records),
		},
		pageOpened: () => nowWatch.pageOpened(),
		onIdle: () => endItself({ stoppedIdle: true }),
	});
	/** Its own end, nobody having asked for it: its record says it has stopped, as `gbench --stop` leaves it. */
	const endItself = (why: Pick<InstanceRecord, "stoppedIdle">) => {
		checkouts.leaveAll();
		const current = readInstanceRecord(canonical);
		if (current?.secret === record.secret)
			writeInstanceRecord({ ...stoppedRecordOf(current), ...why });
		void stopServing();
	};
	const checkouts = new Checkouts(verbContext, (context, isFirst) =>
		startCheckoutWatch(context, isFirst, lifetime),
	);
	const judges = startJudgeWatch(verbContext, lifetime.openPages);
	const startedAt = clock().toISOString();
	const machinery = serveMachinery({
		lifetime,
		folder: canonical,
		pagePort: record.port,
		secret: record.secret,
		startedAt,
		verbContext,
		checkouts,
		onStopAsked: stopServing,
	});
	const { project } = verbContext.records;
	const said = (where: string, what: string) =>
		logToInstance(project.recordsFolder, clock(), where, what);
	const commandsPort = machinery.port as number;
	const pageStarting = PageThread.start({
		port: record.port,
		recordsPath: join(project.recordsFolder, "records.sqlite"),
		folder: canonical,
		machinery: `http://127.0.0.1:${commandsPort}`,
		startedAt,
		onPages: (open) => lifetime.pagesOpen(open),
		onFault: (fault: ProcessFault) => {
			keepFault(fault);
			said(fault.where, fault.what);
		},
		onGaveUp: (why) => {
			said("the bench ends", why);
			endItself({});
		},
	});
	// a folder's instance starts only once the one before has ended: nothing it was sending can still be answered
	verbContext.records.tries.cutSending();
	checkouts.resume(startedFrom);
	const dollarsKept = startKeepingDollars(verbContext.records);
	const nowWatch = startNowWatch(checkouts, lifetime.openPages);
	// what a server wrote while no bench ran is read at once, whichever checkout starts this one
	const intake = startProjectIntake({ ...verbContext, folder: startedFrom });
	// P-2: the first run the page opens finds the project's calls read; a slice at a time, after the start's own reads
	// (a read ahead cut by the instance's end, its records closed, reads nothing more: the next view reads them)
	setTimeout(
		() => void CacheReading.readAhead(verbContext).catch(() => undefined),
		READ_AHEAD_AFTER_START_MS,
	).unref();
	// T81: stopped by a signal, it ends its version servers as `--stop` does; each leads a process group of its own
	for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const)
		process.once(signal, () => void stopServing());
	return pageStarting.then(() => {
		void sayCommandsPort(canonical, commandsPort);
	});
}

/** Where commands go, said in the instance's record once whoever started it has written its last there, the pid; not
 * written by then, commands go by the page's address. */
async function sayCommandsPort(
	canonical: string,
	commandsPort: number,
): Promise<void> {
	const own = () => {
		const current = readInstanceRecord(canonical);
		return current?.pid === process.pid ? current : undefined;
	};
	await waitUntil(
		async () => own() !== undefined,
		OWN_PID_RECORDED_WITHIN_MS,
		"the pid in the instance's record",
		20,
	).catch(() => undefined);
	const current = own();
	if (current) writeInstanceRecord({ ...current, commandsPort });
}

/**
 * How the project's capture files are taken in (T15b: every checkout's hook writes in one folder): each call, each
 * invocation, made a run of the checkout its file's process ran in, at that checkout's commit.
 */
function intakeOf({ records, folder, clock }: InstanceContext) {
	// app-project#1261: no langgraph.json, an app project: its runs are made from its captured calls, nothing attached
	const isApp = Project.isApp(folder);
	const key = Records.keyOf(folder);
	const checkoutOf = (file: string) => {
		const checkout = Calls.captured.checkoutOf(file, key);
		const at = existsSync(checkout) ? checkout : folder;
		return { at, records: Records.at(records, at) };
	};
	// store-capture §3, project mode: any project takes the app's invocations of its served graphs as runs
	return {
		folder: records.project.captureFolder,
		clock,
		isGone: Capture.writerIsGone,
		...(isApp
			? {
					app: {
						kept: (call: CapturedCallCreation, file: string) => {
							const checkout = checkoutOf(file);
							Runs.keepAppRun(checkout.records, checkout.at, call);
						},
					},
				}
			: {
					keptCall: (call: CapturedCallCreation, file: string) => {
						const checkout = checkoutOf(file);
						Runs.keepAppRun(checkout.records, checkout.at, call, false);
					},
				}),
		keptEntry: (line: InvokeLine, file: string, seeded?: SeededRoot) => {
			const checkout = checkoutOf(file);
			Runs.keepEntry(checkout.records, checkout.at, line, seeded);
		},
		keptOutput: (line: InvokeOutputLine, file: string) =>
			Runs.keepEntryOutput(checkoutOf(file).records, line),
		keptStep: (line: StepLine, file: string) =>
			Runs.keepEntryStep(checkoutOf(file).records, line),
		touchedRoots: (
			roots: ReadonlySet<string>,
			ended: ReadonlyMap<string, RootEnd>,
		) => Recording.tagEntries(records, roots, ended),
		rootsClosed: (closings: RootClosing[], file: string) =>
			Runs.closeEntryRuns(checkoutOf(file).records, closings),
	};
}

/** The project's capture folder read in every second (T15b: every checkout's hook writes there), `hook.json` kept current. */
function startProjectIntake(context: InstanceContext) {
	const { records } = context;
	// a capture folder an earlier owner-only cut left unreadable: repaired once, before the intake reads it
	repairUnreadableFolder(records.project.captureFolder);
	Experiment.leftBehind(records);
	let hookSettingsAt = Number.NEGATIVE_INFINITY;
	return Calls.captured.startIntake(records, {
		...intakeOf(context),
		beforeRead: () => {
			if (performance.now() - hookSettingsAt < KEEP_HOOK_SETTINGS_EVERY_MS)
				return;
			hookSettingsAt = performance.now();
			Recording.keepHookSettings(records);
		},
	});
}

/** What runs for one checkout while it uses the bench: its attached servers watched. */
function startCheckoutWatch(
	context: InstanceContext,
	isFirst: boolean,
	lifetime: InstanceLifetime,
) {
	const { folder } = context;
	// a model priced since: what its answers cost is in no spend yet
	Cost.countOlder(context);
	const watch = startServerWatch(context, lifetime, {
		attaches: !Project.isApp(folder),
		// whose server answers at a default address is not known once several checkouts use the bench
		defaults: () => !context.checkouts?.several(),
		isFirst,
	});
	return {
		startAttached: watch.startAttached,
		stop: () => watch.stop(),
	};
}
