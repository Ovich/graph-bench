// `gbench purge [<graph_id>|<graph_id>/<run>|<graph_id>/thread:<id>] [--all]` (capture-hook#D14, #D24): the captured calls deleted, all, one graph's, or every
// record of the folder; the answer says what was removed. It reads the capture files first, so nothing the hook just
// wrote comes back after.

import { rmSync } from "node:fs";
import {
	COPIES_KEPT_DAYS,
	EXIT,
	type PurgeOlderData,
} from "@graph-bench/contracts";
import { Calls, type CapturedPurge, type StoreFilesPurge } from "../calls";
import { Capture, type ProcessProbe } from "../capture";
import { beforePurge, countPurged } from "../cost";
import { Discovery } from "../discovery";
import { Experiment } from "../experiment";
import { Lab } from "../lab";
import { gbenchLine } from "../lib/command-lines";
import { folderSize, sizeOnDisk } from "../lib/folder-size";
import { parseOlderThan } from "../lib/older-than";
import { plural } from "../lib/plural";
import { sizeWords } from "../lib/size-words";
import { answerOf, refused } from "../lib/verb-answers";
import { okRefusalOf } from "../lib/verb-table";
import { Records } from "../records";
import { Runs } from "../runs";
import { Versions } from "../versions";
import { removeRecordedFiles } from "./recorded-files";
import type { VerbHandler } from "./verb-routes";

/** T119: a purge deletes: its age is the agent's to write, never one picked for it. */
const olderThanFill = () => `fill: ${gbenchLine("purge", "--older-than")} <n>d`;

export const purgeVerb: VerbHandler = async (context, request) => {
	const { records } = context;
	const waits = Lab.sendWaitLines(records);
	if (waits.length)
		return refused(
			context,
			"purge",
			"labs are being sent or queued: purge once they are in",
			waits,
		);
	const graphId = request.args[0];
	const all = request.flags.all === true;
	const olderThan = request.flags["older-than"];
	if (olderThan !== undefined)
		return purgedOlderThan(context, request.args, all, olderThan);
	if (request.flags.versions === true)
		return purgedVersions(context, request.args.length > 0 || all);
	// final-walk: a bare `thread:` names no graph and no thread, never a graph called `thread:`
	if (Runs.isBlankThread(graphId))
		return refused(context, "purge", Runs.BLANK_THREAD_WHY, ["gbench show"]);
	if (graphId !== undefined && all)
		return refused(
			context,
			"purge",
			"--all takes no target: it purges every record of this project",
			[gbenchLine("purge", graphId)],
		);
	if (request.args.length > 1)
		return refused(context, "purge", "purge takes one target at most", [
			gbenchLine("purge", "<graph_id>"),
		]);
	Calls.captured.readProject(records, context.clock);
	if (all) {
		const withoutOk = okRefusalOf("purge", request.args, request.flags);
		if (withoutOk)
			return refused(context, "purge", withoutOk.why, withoutOk.next);
		return purgedEverything(context);
	}
	sayUpgradeCopies(context);
	const experiment = /^exp:(\d+)$/.exec(graphId ?? "")?.[1];
	if (experiment !== undefined)
		return purgedExperiment(context, Number(experiment));
	if (graphId !== undefined && isRunOrThreadAddress(graphId))
		return purgedRuns(context, graphId);
	if (graphId === undefined) {
		// T93: what the purged calls cost still counts, taken before they go
		const before = beforePurge(records);
		const purge = withWriters(
			records,
			Calls.captured.purgeOfEveryGraph(records),
		);
		const kept = records.runsKeptForCases();
		countPurged(records, before);
		records.reclaimSpace();
		return answerOf(
			context,
			"purge",
			purgedLines(
				`purged ${plural(purge.calls, "captured call")} (every graph's)`,
				purge,
				kept,
			),
			["gbench"],
			EXIT.done,
			{
				removed: purge.calls,
				...(kept.length ? { keptForCases: kept } : {}),
				files: {
					...purge.files,
					rewritten: purge.rewritten,
					leftLive: purge.leftLive,
				},
			},
		);
	}
	const known =
		records.graphs.get(graphId) !== undefined ||
		records.runs.countOf(graphId) > 0;
	if (!known)
		return refused(context, "purge", `no graph ${graphId} here`, ["gbench"]);
	const before = beforePurge(records);
	const purge = withWriters(
		records,
		Calls.captured.purgeOfGraph(records, {
			graphId,
			assistantIds: assistantIdsOf(context, graphId),
		}),
	);
	const kept = records.runsKeptForCases(
		records.runs
			.list({ graphId, limit: Number.MAX_SAFE_INTEGER })
			.map(({ runId }) => runId),
	);
	countPurged(records, before);
	records.reclaimSpace();
	return answerOf(
		context,
		"purge",
		purgedLines(
			`purged ${plural(purge.calls, "captured call")} of ${graphId}`,
			purge,
			kept,
		),
		["gbench"],
		EXIT.done,
		{
			removed: purge.calls,
			graphId,
			...(kept.length ? { keptForCases: kept } : {}),
			files: {
				...purge.files,
				rewritten: purge.rewritten,
				leftLive: purge.leftLive,
			},
		},
	);
};

/**
 * `purge --older-than <dur>` (index slice #1242 §5.2): the runs ended before the cutoff, each by its own age, in three steps. Select;
 * then the files, best-effort (the captured calls of their runs and the lab folders, a file that cannot go named with
 * why); then the rows in one transaction, swept and reclaimed. The files go first, so a captured call can be gone while
 * its run's rows stay if the delete fails.
 */
function purgedOlderThan(
	context: Parameters<VerbHandler>[0],
	args: string[],
	all: boolean,
	olderThan: string | boolean,
) {
	const { records } = context;
	if (all || args.length > 0)
		return refused(
			context,
			"purge",
			"--older-than takes no target and no --all: it purges this project's runs older than the age",
			[olderThanFill()],
		);
	const ms = typeof olderThan === "string" ? parseOlderThan(olderThan) : null;
	if (ms === null || typeof olderThan !== "string")
		return refused(
			context,
			"purge",
			"--older-than takes <n>m|h|d|w: minutes, hours, days or weeks, n above 0",
			[olderThanFill()],
		);
	Calls.captured.readProject(records, context.clock);
	sayUpgradeCopies(context);
	const home = records.project.recordsFolder;
	const bytesBefore = folderSize(home);
	const cutoff = new Date(context.clock().getTime() - ms);
	const selected = records.runsBefore(cutoff);
	const notRemoved: PurgeOlderData["notRemoved"] = [];
	// T93: the budget's count before anything goes, its captured calls included
	const before = beforePurge(records);
	let liveFiles: string[] = [];
	let callsOfNoRun = 0;
	try {
		const purge = Calls.captured.purgeOlder(records, {
			runIds: selected.runs.map((run) => run.runId),
			startedBefore: cutoff.toISOString(),
		});
		callsOfNoRun = purge.ofNoRun;
		liveFiles = [...liveFileLines(purge), ...storeLines(purge.store)];
	} catch (error) {
		notRemoved.push({
			name: records.project.captureFolder,
			why: error instanceof Error ? error.message : String(error),
		});
	}
	for (const lab of selected.labs)
		try {
			rmSync(lab.folder, { recursive: true, force: true });
		} catch (error) {
			notRemoved.push({
				name: lab.folder,
				why: error instanceof Error ? error.message : String(error),
			});
		}
	const deleted = records.deleteRuns(selected.runs);
	countPurged(records, before);
	Lab.forgetGone(records);
	const bytesAfter = folderSize(home);
	const data: PurgeOlderData = {
		olderThan,
		...deleted,
		callsOfNoRun,
		kept: selected.kept.runs,
		bytesBefore,
		bytesAfter,
		notRemoved,
	};
	const freed = Math.max(0, bytesBefore - bytesAfter);
	return answerOf(
		context,
		"purge",
		[
			deleted.runs === 0 && !callsOfNoRun
				? `nothing older than ${olderThan} to remove`
				: `removed ${plural(deleted.runs, "run")} and ${plural(deleted.labs, "lab")} older than ${olderThan} · freed ${megabytes(freed)}`,
			...(callsOfNoRun
				? [
						`removed ${plural(callsOfNoRun, "captured call")} of no run kept, older than ${olderThan}`,
					]
				: []),
			...keptLines(selected.kept),
			// said only when something went (V1-43)
			...(deleted.runs === 0
				? []
				: [
						"the files go first, best-effort, then the rows: a file that could not go is named below",
					]),
			...notRemoved.map((file) => `left ${file.name}: ${file.why}`),
			...liveFiles,
		].join("\n"),
		["gbench"],
		EXIT.done,
		data,
	);
}

/** `kept 3 runs as old: 2 fill a case, 1 is called by a run that stays, or calls one`. */
function keptLines({
	runs,
	fillingCases,
}: ReturnType<Records["runsBefore"]>["kept"]): string[] {
	if (!runs) return [];
	const beside = runs - fillingCases;
	const who = (count: number) =>
		count < runs ? String(count) : count === 1 ? "it" : "each";
	const isOne = (count: number) => count === 1 || count === runs;
	const reasons = [
		...(fillingCases
			? [
					`${who(fillingCases)} ${isOne(fillingCases) ? "fills" : "fill"} a case`,
				]
			: []),
		...(beside
			? [
					isOne(beside)
						? `${who(beside)} is called by a run that stays, or calls one`
						: `${who(beside)} are called by a run that stays, or call one`,
				]
			: []),
	];
	return [`kept ${plural(runs, "run")} as old: ${reasons.join(", ")}`];
}

/**
 * `purge exp:<n>` (T59b): one experiment, the only way one goes (never by age); a running one is ended first. What it
 * cost today still counts on its budget.
 */
function purgedExperiment(context: Parameters<VerbHandler>[0], n: number) {
	const { records } = context;
	const record = records.experiments.get(n);
	if (!record)
		return refused(context, "purge", `no experiment exp:${n} here`, [
			"gbench show",
		]);
	if (record.state === "running")
		return refused(
			context,
			"purge",
			`exp:${n} is running: end it first (gbench finish ends it for free), then purge it`,
			["gbench finish"],
		);
	const before = beforePurge(records);
	// its replays' store first, while its samples still say which are its own (T95)
	const store = Calls.captured.purgeStoreOf(records, { experiment: n });
	const purged = Experiment.purge(records, n);
	countPurged(records, before);
	return answerOf(
		context,
		"purge",
		[
			`purged exp:${n}: ${plural(purged.samples, "replay")}, ${plural(purged.comparisons, "comparison")} and what its judges wrote; its cases and versions stay, others share them; what it cost today still counts on its budget`,
			...storeLines(store),
			...purged.files.map((path) => `removed ${path}`),
		].join("\n"),
		["gbench"],
		EXIT.done,
		{ removed: purged.samples, experiment: n, files: purged.files },
	);
}

/**
 * `purge --versions` (T73): the version servers stopped and the worktrees the bench made under `<records>/versions/`
 * removed from the person's repository; no record, spend or experiment goes, so it needs no yes. A replay makes its
 * worktree again.
 */
async function purgedVersions(
	context: Parameters<VerbHandler>[0],
	hasTarget: boolean,
) {
	if (hasTarget)
		return refused(
			context,
			"purge",
			"--versions takes no target and no --all: it removes the versions' worktrees the bench made",
			[gbenchLine("purge", "--versions")],
		);
	// D5-1: the version servers are up only while a line is at work; an experiment with none is no reason to wait
	const running = context.records.experiments.running();
	if (running && Experiment.isAtWork(context.records))
		return refused(
			context,
			"purge",
			`exp:${running.n} is running on the version servers: end it first (gbench finish ends it for free), then purge --versions`,
			["gbench finish", gbenchLine("purge", "--versions")],
		);
	const worktrees = await Versions.removeFolders(Versions.at(context));
	const freed = worktrees.reduce((sum, { bytes }) => sum + bytes, 0);
	return answerOf(
		context,
		"purge",
		[
			worktrees.length === 0
				? "no version worktree to remove; the version servers are stopped"
				: `removed ${plural(worktrees.length, "version worktree")} from your repository (git worktree remove, each alone; never a prune of your other worktrees) · freed ${sizeWords(freed)}; the version servers are stopped`,
			...worktrees.map(
				({ path, bytes }) => `removed ${path} (${sizeWords(bytes)})`,
			),
			"no record, spend or experiment removed; a replay makes its worktree again. With gbench --stop, a scratch home is then a plain folder you can delete",
		].join("\n"),
		["gbench"],
		EXIT.done,
		{ worktrees, freed },
	);
}

const megabytes = (bytes: number) => `${(bytes / 1_048_576).toFixed(1)} MB`;

/** `<graph_id>/<run>`, `<graph_id>/thread:<id>`, `<graph_id>/@last` or a bare `@last`, as against a graph_id alone. */
const isRunOrThreadAddress = (typed: string) =>
	typed.includes("/") || typed.startsWith("@");

/** `purge <graph_id>/<run>` and `<graph_id>/thread:<id>`: the captured calls of that run, or of every run of that thread. */
function purgedRuns(context: Parameters<VerbHandler>[0], typed: string) {
	const addressed = Runs.addressed(context, "purge", typed);
	if ("exit" in addressed) return addressed;
	const { address, runIds } = addressed;
	const before = beforePurge(context.records);
	const purge = Calls.captured.purgeOfRuns(context.records, runIds);
	const kept = context.records.runsKeptForCases(runIds);
	countPurged(context.records, before);
	context.records.reclaimSpace();
	return answerOf(
		context,
		"purge",
		purge.calls === 0 && storeLines(purge.store).length === 0
			? keptForCasesLines(kept).join("\n") || `nothing captured for ${address}`
			: [
					`purged ${plural(purge.calls, "captured call")} of ${address}`,
					...keptForCasesLines(kept),
					...rewrittenFileLines(purge),
					...liveFileLines(purge),
					...storeLines(purge.store),
				].join("\n"),
		["gbench"],
		EXIT.done,
		{
			removed: purge.calls,
			address,
			...(kept.length ? { keptForCases: kept } : {}),
			files: { rewritten: purge.rewritten, leftLive: purge.leftLive },
		},
	);
}

type RunsKeptForCases = ReturnType<Records["runsKeptForCases"]>;

/** How many runs kept for a case are named before the rest are counted. */
const KEPT_RUNS_NAMED = 10;

/** `kept intake_js/r5 whole, with profile_js/r1 (one called the other): it fills the case first-intake of exp:1; …`. */
function keptForCasesLines(kept: RunsKeptForCases): string[] {
	const more = kept.length - KEPT_RUNS_NAMED;
	return [
		...kept.slice(0, KEPT_RUNS_NAMED).map(({ run, cases, beside }) => {
			const withIt = beside.length
				? `, with ${beside.join(", ")} (${beside.length === 1 ? "one called the other" : "they ran in one call"})`
				: "";
			return `kept ${run} whole${withIt}: it fills the ${cases.length === 1 ? "case" : "cases"} ${cases.join(", ")}; while it does, only gbench purge --all deletes it`;
		}),
		...(more > 0
			? [`kept ${plural(more, "more run")} whole, each filling a case`]
			: []),
	];
}

/** An ended process's files rewritten without the purged calls' lines (field-017#D3, T61). */
const rewrittenFileLines = ({ rewritten }: Pick<CapturedPurge, "rewritten">) =>
	rewritten.length === 0
		? []
		: [
				`rewrote ${plural(rewritten.length, "capture file")} without their lines`,
			];

/** A running server's file of today keeps the purged calls' lines (T60): said, with why they stay gone. */
const liveFileLines = (purge: Pick<CapturedPurge, "leftLive">) =>
	purge.leftLive.map(
		({ path, calls }) =>
			`${calls} ${calls === 1 ? "call's" : "calls'"} raw lines stay in a running server's file of today (${path}) until retention removes it tomorrow; they're out of the records now and won't come back`,
	);

/** A purge of some records reaches none of what an upgrade or a gather copied: said with its size and when it goes, so
 * nobody takes it for gone. */
function sayUpgradeCopies({ records, notes }: Parameters<VerbHandler>[0]) {
	const { recordsFolder } = records.project;
	const gathered = Records.checkoutCopiesOf(recordsFolder);
	for (const path of Records.copyFoldersIn(recordsFolder))
		notes?.push(
			path === gathered
				? `not purged: ${path} (${sizeWords(sizeOnDisk(path))}), the records of each checkout as a gather found them; removed ${COPIES_KEPT_DAYS.gather} days after it, or by gbench purge --all`
				: `not purged: ${path} (${sizeWords(sizeOnDisk(path))}), the records as an upgrade found them; removed ${COPIES_KEPT_DAYS.upgrade} days after it, or by gbench purge --all`,
		);
}

/** What a purge removed, each kind on a line: the rows, the raw capture files, and the files it had to leave (D34d). */
function purgedLines(
	rows: string,
	purge: CapturedPurge,
	keptForCases: RunsKeptForCases,
): string {
	const { removed, kept } = purge.files;
	return [
		rows,
		...keptForCasesLines(keptForCases),
		`removed ${plural(removed.length, "capture file")} from the capture folder`,
		...kept.map(
			(file) =>
				`left ${file.name}: ${file.why}; its calls are deleted from the records only`,
		),
		...rewrittenFileLines(purge),
		...liveFileLines(purge),
		...storeLines(purge.store),
	].join("\n");
}

/**
 * What a purge did to the store the hook kept (T95): the invocations gone with their inputs, store calls, snapshots and
 * the items no other one holds; their lines in the capture files; and what it kept, with who needs it.
 */
function storeLines(store: StoreFilesPurge): string[] {
	const { replayed } = store.kept;
	return [
		...(store.entries.length === 0
			? []
			: [
					`purged the store of ${plural(store.entries.length, "invocation")} (inputs, configurables, store calls, snapshots) and ${plural(store.items.length, "store item")} no other one holds`,
				]),
		...(store.rewritten.length === 0
			? []
			: [
					`rewrote ${plural(store.rewritten.length, "capture file")} without their store lines`,
				]),
		...store.leftLive.map(
			({ path, calls }) =>
				`${calls} ${calls === 1 ? "invocation's" : "invocations'"} store lines stay in a running server's file of today (${path}) until retention removes it; they're out of the records now and won't come back`,
		),
		...(replayed.entries === 0
			? []
			: [
					`kept the store of ${plural(replayed.entries, "invocation")}: ${replayed.by.join(", ")} still ${replayed.by.length === 1 ? "needs" : "need"} it for ${replayed.by.length === 1 ? "its" : "their"} replays; it goes with them, by gbench purge exp:<n> or purge --all`,
				]),
		...store.kept.nestedIn.map(
			({ graph, invocations, ran }) =>
				`kept: the store of ${plural(invocations, "invocation")} of ${graph} that ran ${ran} inside; another graph's store goes with it (gbench purge ${graph})`,
		),
	];
}

/** `purge --all`: every record of the folder, its capture files, its lab folders, its judges' files, the versions'
 * worktrees the bench made; the attached servers stay. */
async function purgedEverything(context: Parameters<VerbHandler>[0]) {
	const { records } = context;
	const runs = records.runs.list({ limit: Number.MAX_SAFE_INTEGER }).length;
	const worktrees = await Versions.removeFolders(Versions.at(context));
	const before = beforePurge(records);
	const removal = removeRecordedFiles(records);
	const { labs, labsFolder } = removal;
	const purge = withWriters(records, removal.captured);
	records.purgeEverything();
	Records.forgetCommands(records.project.recordsFolder);
	// the runs to come are kept as before
	records.recordings.start();
	// a purge gives the day nothing to spend again
	countPurged(records, before);
	Lab.forgetGone(records);
	return answerOf(
		context,
		"purge",
		[
			`purged every record of this project, for every checkout: ${plural(runs, "run")}, ${plural(purge.calls, "captured call")}, the store of ${plural(purge.store.entries.length + purge.store.kept.entries, "invocation")} and the rest of what the bench kept; the attached servers stay, and what today cost still counts on its budget`,
			`removed ${plural(purge.files.removed.length, "capture file")} and ${plural(labs, "lab folder")} (${labsFolder})`,
			...removal.upgradeCopies.map(
				(path) =>
					`removed ${path}, kept by ${path === Records.checkoutCopiesOf(records.project.recordsFolder) ? "a gather" : "an upgrade"}`,
			),
			...removal.ofExperiments.map(
				({ path, what }) => `removed ${path}, ${what}`,
			),
			...worktrees.map(
				({ path, bytes }) =>
					`removed ${path} (${sizeWords(bytes)}), a worktree the bench made to serve versions`,
			),
			...purge.files.kept.map((file) => `left ${file.name}: ${file.why}`),
			...liveFileLines(purge),
		].join("\n"),
		["gbench"],
		EXIT.done,
		{ runs, captured: purge.calls, labs, files: purge.files },
	);
}

function assistantIdsOf(
	context: Parameters<VerbHandler>[0],
	graphId: string,
): string[] {
	const assistant = Discovery.open(context.records, context).assistantOf(
		graphId,
	);
	return assistant === undefined ? [] : [assistant];
}

/**
 * A capture file left because a process still writes it names what that process is (dev-mode fix): the attached
 * server, or another program named by its command line. Nothing is stopped: the human or the agent decides.
 */
function withWriters(
	records: Parameters<VerbHandler>[0]["records"],
	purge: CapturedPurge,
	probe?: ProcessProbe,
): CapturedPurge {
	const { kept } = purge.files;
	if (kept.length === 0) return purge;
	// every checkout's hook writes in the project's folder (T15b): the servers attached from any of them
	const writers = Capture.writersIn(
		records.project.captureFolder,
		records.checkouts
			.seen()
			.flatMap((checkout) => Records.at(records, checkout).servers.list())
			.map((server) => server.url),
		probe,
	);
	const roles = new Map(
		writers.map((writer) => [writer.pid, Capture.writerRole(writer)]),
	);
	return {
		...purge,
		files: {
			...purge.files,
			kept: kept.map((file) => {
				const role = roles.get(Number.parseInt(file.name, 10));
				return role === undefined
					? file
					: { ...file, why: `${file.why}: ${role}` };
			}),
		},
	};
}
