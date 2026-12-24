// Recording (recording#D1-D7): the project's switch, for all its checkouts (T15b), off by default. While it is on, the bench keeps the runs started
// in the open recording, their calls, states and the capture hook's exact calls; while off, nothing new is kept. The page's
// Record button and `gbench record on|off` drive it. The capture hook reads the switch per call from a flag file in its
// capture folder (recording#D5), so turning it on or off needs no server restart.
import {
	existsSync,
	mkdirSync,
	rmdirSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
	EXIT,
	type RecordingSummary,
	type RecordingSwitch,
	shownStatusOf,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import { Capture, thisBuildsHook } from "../capture";
import { codeWords } from "../lib/code-words";
import {
	CAPTURE_ON_LINE,
	gbenchLine,
	RECORD_ON_LINE,
} from "../lib/command-lines";
import { idsApart } from "../lib/ids-apart";
import { localTimeOfDayText } from "../lib/local-time";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext, VerbHandler } from "../lib/verb-handler";
import {
	type RecordingRecord,
	type Records,
	Records as RecordsOf,
	SEEDED_STARTED_BY,
} from "../records";
import { Versions } from "../versions";
import {
	declaredWalkWords,
	hookErrorsLines,
	hookErrorsOf,
	poolBriefLines,
	poolGraphsOf,
	poolLines,
	type StepCasesSaid,
	stepCasesByGraph,
} from "./pool-status";
import {
	retagForChangedProgram,
	tagEntries,
	tagsFaultOf,
	takeRetaggedUnsaid,
} from "./pool-tags";

type InstanceContext = VerbContext<Records>;

/** `14:05`, the machine's local time, as the CLI prints an attach's. */
function localTimeOf(iso: string): string {
	const time = new Date(iso);
	return `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
}

/** The flag file the capture hook checks before keeping a call (recording#D5); its presence is the switch. */
export const RECORDING_FLAG_FILE = "recording";

export { RECORD_ON_LINE };

function switchOf(records: Records): RecordingSwitch {
	const open = records.recordings.current();
	const { now, earlier } = hookErrorsOf(records);
	return {
		...(open
			? { on: true, id: open.id, since: open.startedAt }
			: { on: false }),
		...(now ? { hookErrors: now } : {}),
		// an older hook's errors, folded: never red, never counted as now's
		...(earlier
			? {
					hookErrorsEarlier: {
						...earlier,
						before: thisBuildsHook(),
					},
				}
			: {}),
	};
}

/** The flag file and `hook.json` follow the records' switch: written while on, removed while off (recording#D5); while
 * on, why the hook cannot keep the store, when it cannot. */
function syncFlag(records: Records): string | undefined {
	const flag = join(records.project.captureFolder, RECORDING_FLAG_FILE);
	try {
		if (records.recordings.current()) {
			// with its inherited access on Windows and 0700 elsewhere, so the hook only ever writes into it (D34c)
			mkdirSync(records.project.captureFolder, {
				recursive: true,
				...(process.platform === "win32" ? {} : { mode: 0o700 }),
			});
			if (!existsSync(flag)) writeFileSync(flag, "on\n");
			return Versions.writeHookSettings(
				records.project.captureFolder,
				checkoutsOnDisk(records),
			);
		} else {
			rmSync(flag, { force: true });
			removeHookSettings(records.project.captureFolder);
			// nothing else in it: the folder the switch made goes with it
			rmdirSync(records.project.captureFolder);
			rmdirSync(dirname(records.project.captureFolder));
		}
	} catch (error) {
		// the capture folder unwritable: the hook keeps what it kept before; the records' switch still holds
		return records.recordings.current()
			? `${records.project.captureFolder} not writable: ${(error as Error).message}`
			: undefined;
	}
}

/** Recording off, or a capture folder retired: its `hook.json` goes with the flag. */
const removeHookSettings = (captureFolder: string): void =>
	rmSync(join(captureFolder, Versions.HOOK_SETTINGS_FILE), { force: true });

/** The project's checkouts still on disk, the one these records are read for first: what `hook.json` says they serve. */
const checkoutsOnDisk = (records: Records): [string, ...string[]] => [
	records.project.folder,
	...records.checkouts
		.seen()
		.filter((each) => each !== records.project.folder && existsSync(each)),
];

/**
 * While recording, the flag and a `hook.json` saying what the checkouts' files say now: one recording since before an
 * upgrade that brought `hook.json` gets it without being switched again.
 */
function keepHookSettings(records: Records): void {
	if (records.recordings.current()) syncFlag(records);
}

/** A capture folder a checkout had before one a project (T15b), its flag and `hook.json` gone: a hook started with it
 * keeps nothing more there. Run once, by the gather. */
function retireCaptureFolder(before: string): void {
	rmSync(join(before, RECORDING_FLAG_FILE), { force: true });
	removeHookSettings(before);
}

/** `recording on for JOBAPP (all its checkouts)` (T15b): the switch is the project's, as record's and doctor's lines say. */
const onWordsOf = (project: { name: string }): string =>
	`recording on for ${project.name} (all its checkouts)`;

const nameOf = (recording: RecordingRecord) =>
	recording.before ? "before recordings" : `rec ${recording.id}`;

/** The bytes of a closed recording never change; an open one's are read each time. */
function bytesOf(records: Records, recording: RecordingRecord): number {
	const all = RecordsOf.memoryOf(
		records,
		"closed recordings' bytes",
		() => new Map<number, number>(),
	);
	const bytes =
		all.get(recording.id) ?? records.recordings.bytesOf(recording.id);
	if (recording.endedAt !== undefined) all.set(recording.id, bytes);
	return bytes;
}

/** `GET /api/recordings`: every recording, newest first (recording#D2); read when the selector opens, never on the poll. */
function summaries(records: Records): RecordingSummary[] {
	return records.recordings.list().map((recording) => ({
		id: recording.id,
		name: nameOf(recording),
		startedAt: recording.startedAt,
		...(recording.endedAt ? { endedAt: recording.endedAt } : {}),
		live: recording.endedAt === undefined && !recording.before,
		runCount: recording.runCount,
		graphs: recording.graphs,
		bytes: bytesOf(records, recording),
		cut: recording.cut,
	}));
}

/** Turns recording on: a new recording opens, unless one is open. `"the page"`: its Record switch, stamped so in the on
 * line (V4-7b); else `record on`, whose own row says it: the on line folds into it,
 * one act in Activity (D3-2). */
function start(context: InstanceContext, by?: "the page"): RecordingRecord {
	const { records } = context;
	const already = records.recordings.current();
	const opened = already ?? records.recordings.start();
	if (by && !already) records.meta.set(BY_PAGE_KEY, "1");
	syncFlag(records);
	if (!already)
		records.activity.add({
			kind: "event",
			act: true,
			text: `${onWordsOf(records.project)}: its runs are kept`,
			...(by ? {} : { saidByVerb: true as const }),
		});
	return opened;
}

/** What cuts a recording's runs still running, and says how many (recording#D4): runs/', handed in by the instance. */
type CutRunning = (context: InstanceContext, recording: number) => number;

/** V4-7b: set while the recording open was turned on by the page's Record switch. */
const BY_PAGE_KEY = "recording:by-page";

/**
 * `recording on for <project> (all its checkouts) (rec 3, since 12:01, by the page)`, its day before it on another one, and `(no hooked app
 * running)` while no hooked process writes its capture folder, never taken for a capture under way (T116a); off: undefined.
 */
function onSinceOf(records: {
	recordings: Pick<Records["recordings"], "current">;
	meta: Pick<Records["meta"], "get">;
	project: { name: string; captureFolder: string };
}): string | undefined {
	const open = records.recordings.current();
	if (!open) return undefined;
	const idle = Capture.hookedAppRunning(records.project.captureFolder)
		? ""
		: " (no hooked app running)";
	const by = records.meta.get(BY_PAGE_KEY) ? ", by the page" : "";
	return `${onWordsOf(records.project)} (${nameOf(open)}, since ${localTimeOfDayText(open.startedAt)}${by})${idle}`;
}

/** `, 1 cut by stop` after what a stop kept; nothing when it cut none. */
const cutWordsOf = (cut: number): string => (cut ? `, ${cut} cut by stop` : "");

/** Turns recording off: what the hook wrote last is read in, then every open recording of the project closes, whichever
 * checkout opened it (F20), a run of theirs still running cut (recording#D4). `"the page"`: its Record switch; else
 * `record off`, whose own row says it (V1-55). Returns those closed, newest first. */
function stop(
	context: InstanceContext,
	cutRunning: CutRunning,
	by?: "the page",
): RecordingRecord[] {
	const { records } = context;
	records.meta.set(BY_PAGE_KEY, "");
	const open = records.recordings.open();
	if (!open.length) {
		syncFlag(records);
		return [];
	}
	// a run belongs to the recording open when it is read: one read after this closes would be in none
	Calls.captured.readNow(records, { folder: records.project.captureFolder });
	for (const { id } of open) cutRunning(context, id);
	const closed = records.recordings.stop();
	syncFlag(records);
	const sumOf = (count: "runCount" | "cut") =>
		closed.reduce((sum, recording) => sum + recording[count], 0);
	records.activity.add({
		kind: "event",
		act: true,
		text: `recording off for ${records.project.name} (all its checkouts): ${plural(sumOf("runCount"), "run")} kept${cutWordsOf(sumOf("cut"))}; nothing new is kept`,
		...(by ? {} : { saidByVerb: true as const }),
	});
	return closed;
}

/** Why the hook keeps no store while recording, when it cannot (its flag and hook.json kept current on the way). */
const storeIdleOf = (records: Records): string | undefined =>
	records.recordings.current() ? syncFlag(records) : undefined;

/** `rec 3 kept 2 runs`. */
const keptWordsOf = (recording: RecordingRecord): string =>
	`${nameOf(recording)} kept ${plural(recording.runCount, "run")}`;

/** `recording: off · rec 3 kept 2 runs · nothing new is kept` (V4-7): the last recording and what it kept, none: no rec. */
function offLine(records: Records): string {
	const last = records.recordings.list()[0];
	const kept = last ? ` · ${keptWordsOf(last)}` : "";
	return `recording: off${kept} · nothing new is kept`;
}

/** The recording's status line, the brief's first and the page's under its switch (T126, V4-7): on since when, and why
 * the hook keeps no store when it cannot; or off with the recording kept last. */
function statusLine(records: Records, idle = storeIdleOf(records)): string {
	const on = onSinceOf(records);
	const walk = declaredWalkWords(records);
	return on
		? `${on}${idle ? ` · store capture idle: ${idle}` : walk ? ` · ${walk}` : ""}`
		: offLine(records);
}

/** The brief's lines (recording#D1): the status line, while off what the agent does about it, and why its cases lack tags (TAG-1). */
function briefLine(records: Records, idle = storeIdleOf(records)): string {
	const status = statusLine(records, idle);
	const untagged = tagsFaultOf(records);
	return [
		status,
		...(records.recordings.current()
			? []
			: [`to keep runs: ${RECORD_ON_LINE}, or Record on the page`]),
		...(untagged ? [`case tags: ${untagged.fault}`] : []),
	].join("\n");
}

/** The answer of a `run` or `resume` while the bench does not record (recording#D3): the run went on, nothing kept. */
function notRecordedAnswer(
	context: InstanceContext,
	verb: "run" | "resume",
	started: { graphId: string; threadId: string },
): VerbAnswer {
	return answerOf(
		context,
		verb,
		`${started.graphId}/thread:${started.threadId}  started on its server, not kept: recording: off; what it costs counts on the budget all the same\nto keep the next ones: ${RECORD_ON_LINE}, or Record on the page`,
		[RECORD_ON_LINE],
		EXIT.done,
		{ recorded: false, graph: started.graphId, thread: started.threadId },
	);
}

const sizeWords = (bytes: number): string =>
	bytes === 0
		? "0 kB"
		: bytes < 1_000_000
			? `${Math.max(1, Math.round(bytes / 1000))} kB`
			: `${(bytes / 1_000_000).toFixed(1)} MB`;

/** One recording's line, as the selector shows it. */
function recordingLine(recording: RecordingSummary): string {
	return `${recording.live ? "● " : "  "}${recording.name}  ${localTimeOf(recording.startedAt)}${recording.endedAt ? `-${localTimeOf(recording.endedAt)}` : " (recording)"} · ${recording.runCount} run${recording.runCount === 1 ? "" : "s"} · ${recording.graphs.join(", ") || "no graph yet"} · ${sizeWords(recording.bytes)}${recording.cut ? ` · ${recording.cut} cut by stop` : ""}`;
}

/** `17:08:12`, local, for a run's line. */
function localSecondsOf(iso: string): string {
	return new Date(iso).toTimeString().slice(0, 8);
}

/** An app run's nodes, first three, `…`, last: the hint that tells its runs apart; a nested graph's node in parentheses. */
function nodePathOf(nodes: readonly string[]): string {
	const shown = nodes.map((node) =>
		node.includes(" › ") ? `(${node})` : node,
	);
	return (
		shown.length > 4 ? [...shown.slice(0, 3), "…", shown.at(-1)] : shown
	).join(" › ");
}

/** `HH:MM[:SS]` today, local, as a time of day in seconds; undefined when it does not read so. */
function secondsOfDay(text: string): number | undefined {
	const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text);
	if (!match) return undefined;
	const [hours, minutes, seconds] = [match[1], match[2], match[3] ?? "0"].map(
		Number,
	) as [number, number, number];
	return hours < 24 && minutes < 60 && seconds < 60
		? hours * 3600 + minutes * 60 + seconds
		: undefined;
}

const localSecondsOfDay = (iso: string): number => {
	const time = new Date(iso);
	return time.getHours() * 3600 + time.getMinutes() * 60 + time.getSeconds();
};

/** A run's case tags (T85): its invocation's, as the tags program gave them; none when it kept none. */
const caseTagsOf = (
	records: Records,
	run: { graphId: string; name: string },
): string[] => {
	const row = records.runs.get(run);
	return (row && records.entries.ofRun(row.runId)?.tags) ?? [];
};

/** `gbench record <id> [--from HH:MM[:SS]] [--to HH:MM[:SS]]`: one recording's runs, one per line, by graph then thread, oldest first (recording#D7). */
function recordingRunsAnswer(
	context: InstanceContext,
	id: number,
	window: { from?: number; to?: number },
): VerbAnswer {
	// what the hook wrote since the last tick is read first, so the counts agree with a `show` right after
	Calls.captured.readNow(context.records, {
		folder: context.records.project.captureFolder,
	});
	const recording = summaries(context.records).find((each) => each.id === id);
	if (!recording)
		return refused(context, "record", `no recording ${id}`, [
			gbenchLine("record"),
		]);
	const runs = context.records.runs
		.listings({ recording: id, limit: 500 })
		.filter(
			(run) =>
				(window.to === undefined ||
					localSecondsOfDay(run.startedAt) <= window.to) &&
				(window.from === undefined ||
					localSecondsOfDay(run.endedAt ?? new Date().toISOString()) >=
						window.from),
		);
	const lines = [recordingLine(recording)];
	const isSeveral = context.records.checkouts.haveRunsOfSeveral();
	for (const graphId of [...new Set(runs.map((run) => run.graphId))].sort()) {
		lines.push(`  ${graphId}`);
		const ofGraph = runs.filter((run) => run.graphId === graphId).reverse();
		const threads = [...new Set(ofGraph.map((run) => run.threadId))];
		const short = idsApart(threads);
		for (const [at, threadId] of threads.entries()) {
			lines.push(`    ${threadId ? `thread ${short[at]}` : "no thread"}`);
			for (const run of ofGraph.filter((each) => each.threadId === threadId)) {
				const code = isSeveral ? codeWords(run) : "";
				const tags = caseTagsOf(context.records, run);
				lines.push(
					`      ${run.name} ${localSecondsOf(run.startedAt)} ${shownStatusOf(run)}${run.startedBy === SEEDED_STARTED_BY ? " seeded" : ""} ${run.calls} call${run.calls === 1 ? "" : "s"}${run.startedAtNode ? ` (at ${run.startedAtNode})` : ""}${code && ` ${code}`}${run.nodes ? ` [${nodePathOf(run.nodes)}]` : ""}${tags.length ? ` tags ${tags.join(", ")}` : ""}`,
				);
			}
		}
	}
	if (!runs.length) lines.push("  no run in that window");
	// runs come newest first: a window is read in time order, so its next: is its first run; else the latest
	const windowed = window.from !== undefined || window.to !== undefined;
	const pointed = windowed ? runs.at(-1) : runs[0];
	return answerOf(
		context,
		"record",
		lines.join("\n"),
		pointed ? [gbenchLine("show", `${pointed.graphId}/${pointed.name}`)] : [],
		EXIT.done,
		{ recording, runs },
	);
}

/** `gbench record [on|off|<id>]` (recording#D1): the same switch as the page's Record button; a recording's runs. */
export const recordVerbWith =
	(
		cutRunning: CutRunning,
		stepCasesSaid: StepCasesSaid,
	): VerbHandler<Records> =>
	async (context, request) => {
		const which = request.args[0];
		if (
			which !== undefined &&
			/^\d+$/.test(which) &&
			request.args.length === 1
		) {
			const window: { from?: number; to?: number } = {};
			for (const edge of ["from", "to"] as const) {
				const given = request.flags[edge];
				if (given === undefined) continue;
				const seconds =
					typeof given === "string" ? secondsOfDay(given) : undefined;
				if (seconds === undefined)
					return refused(
						context,
						"record",
						`--${edge} takes a local time, HH:MM or HH:MM:SS`,
						[gbenchLine("record", `${which} --from 17:07 --to 17:10`)],
					);
				window[edge] = seconds;
			}
			return recordingRunsAnswer(context, Number(which), window);
		}
		if (request.args.length > 1 || (which && which !== "on" && which !== "off"))
			return refused(
				context,
				"record",
				"record takes on, off, or a recording's number",
				[RECORD_ON_LINE, gbenchLine("record", "off")],
			);
		if (which === "on") {
			start(context);
			return answerOf(
				context,
				"record",
				[
					onSinceOf(context.records),
					declaredWalkWords(context.records),
					"every run is kept until: gbench record off",
				]
					.filter(Boolean)
					.join(" · "),
				// C3 #15: the line that turns it off is in the text, never the next step
				[],
				EXIT.done,
				{ recording: switchOf(context.records) },
			);
		}
		if (which === "off") {
			const closed = stop(context, cutRunning);
			const newestKept = closed.find(({ runCount }) => runCount > 0);
			return answerOf(
				context,
				"record",
				closed.length
					? `recording: off · ${closed.length > 1 ? `${closed.length} recordings closed: ` : ""}${closed.map((each) => `${keptWordsOf(each)}${cutWordsOf(each.cut)}`).join("; ")}`
					: "recording: off (it was not on)",
				// C3 #15: what it kept, never the line that turns it on again
				newestKept ? [gbenchLine("record", String(newestKept.id))] : [],
				EXIT.done,
				{ recording: switchOf(context.records) },
			);
		}
		const recordings = summaries(context.records);
		const storeIdle = storeIdleOf(context.records);
		const ofSteps = stepCasesByGraph(context.records, stepCasesSaid);
		return answerOf(
			context,
			"record",
			[
				briefLine(context.records, storeIdle),
				...poolLines(context.records, ofSteps),
				...(recordings.length ? ["recordings, newest first:"] : []),
				...recordings.map(recordingLine),
			].join("\n"),
			[
				// V1-57: what makes the runs to come usable
				...([...ofSteps.values()].some(({ callsUnkept }) => callsUnkept)
					? [CAPTURE_ON_LINE]
					: []),
				context.records.recordings.current()
					? gbenchLine("record", "off")
					: RECORD_ON_LINE,
				...(recordings[0]
					? [gbenchLine("record", String(recordings[0].id))]
					: []),
			],
			EXIT.done,
			{
				recording: {
					...switchOf(context.records),
					...(storeIdle ? { storeIdle } : {}),
				},
				pool: poolGraphsOf(context.records),
				recordings,
			},
		);
	};

export const Recording = {
	switchOf,
	onWordsOf,
	onSinceOf,
	keepHookSettings,
	retireCaptureFolder,
	tagEntries,
	retagForChangedProgram,
	takeRetaggedUnsaid,
	tagsFaultOf,
	poolGraphsOf,
	poolBriefLines,
	summaries,
	start,
	stop,
	syncFlag,
	briefLine,
	statusLine,
	storeIdleOf,
	hookErrorsOf,
	declaredWalkWords,
	hookErrorsLines,
	notRecordedAnswer,
};
