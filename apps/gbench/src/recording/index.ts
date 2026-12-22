// Recording (recording#D1-D7): each checkout's own switch, off by default. While it is on, the bench keeps the runs started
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
import { basename, dirname, join } from "node:path";
import {
	EXIT,
	type RecordingSummary,
	type RecordingSwitch,
	shownStatusOf,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { Calls } from "../calls";
import { codeWords } from "../lib/code-words";
import { gbenchLine, RECORD_ON_LINE } from "../lib/command-lines";
import { idsApart } from "../lib/ids-apart";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext, VerbHandler } from "../lib/verb-handler";
import {
	type RecordingRecord,
	type Records,
	Records as RecordsOf,
} from "../records";
import { removeHookSettings, writeHookSettings } from "./hook-settings";
import { poolGraphsOf, poolLines } from "./pool-status";
import { tagEntries } from "./pool-tags";

type InstanceContext = VerbContext<Records>;

/** `14:05`, the machine's local time, as the CLI prints an attach's. */
function localTimeOf(iso: string): string {
	const time = new Date(iso);
	return `${String(time.getHours()).padStart(2, "0")}:${String(time.getMinutes()).padStart(2, "0")}`;
}

/** The flag file the capture hook checks before keeping a call (recording#D5); its presence is the switch. */
export const RECORDING_FLAG_FILE = "recording";

export { RECORD_ON_LINE };

/** The bytes of a closed recording never change; an open one's are read each time. */
const bytesKept = new WeakMap<Records, Map<number, number>>();

function switchOf(records: Records): RecordingSwitch {
	const open = records.recordings.current();
	return open
		? { on: true, id: open.id, since: open.startedAt }
		: { on: false };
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
			return writeHookSettings(
				records.project.captureFolder,
				records.project.folder,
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

/** Every checkout recording has its flag and a `hook.json` saying what its files say now: one recording since before
 * an upgrade that brought `hook.json` gets it without being switched again. */
function keepHookSettings(records: Records): void {
	for (const each of RecordsOf.everyCheckout(records))
		if (each.recordings.current()) syncFlag(each);
}

/** The checkout as the person knows it on the page: its folder's name. */
const checkoutWordsOf = (records: Records): string =>
	basename(records.project.folder);

const nameOf = (recording: RecordingRecord) =>
	recording.before ? "before recordings" : `rec ${recording.id}`;

function bytesOf(records: Records, recording: RecordingRecord): number {
	let all = bytesKept.get(records);
	if (!all) {
		all = new Map();
		bytesKept.set(records, all);
	}
	const bytes =
		all.get(recording.id) ?? records.recordings.bytesOf(recording.id);
	if (recording.endedAt !== undefined) all.set(recording.id, bytes);
	return bytes;
}

/** `GET /api/recordings`: every recording, newest first (recording#D2); read when the selector opens, never on the poll. */
function summaries(
	records: Records,
	checkouts?: InstanceContext["checkouts"],
): RecordingSummary[] {
	// a checkout's hook is kept while it is there (Q1, T22b): on hold only once it is gone
	const isOnHold = ({ endedAt, before, checkout }: RecordingRecord) =>
		endedAt === undefined &&
		!before &&
		checkouts?.uses(checkout) === false &&
		!existsSync(checkout);
	return records.recordings.list().map((recording) => ({
		id: recording.id,
		name: nameOf(recording),
		startedAt: recording.startedAt,
		...(recording.endedAt ? { endedAt: recording.endedAt } : {}),
		live:
			recording.endedAt === undefined &&
			!recording.before &&
			!isOnHold(recording),
		...(isOnHold(recording) ? { onHold: true as const } : {}),
		runCount: recording.runCount,
		graphs: recording.graphs,
		bytes: bytesOf(records, recording),
		cut: recording.cut,
	}));
}

/** Turns recording on: a new recording opens, unless one is open. */
function start(context: InstanceContext): RecordingRecord {
	const { records } = context;
	const already = records.recordings.current();
	const opened = already ?? records.recordings.start();
	syncFlag(records);
	if (!already)
		records.activity.add({
			kind: "event",
			act: true,
			text: `recording started in ${checkoutWordsOf(records)}: its runs are kept`,
		});
	return opened;
}

/** What cuts a recording's runs still running, and says how many (recording#D4): runs/', handed in by the instance. */
type CutRunning = (context: InstanceContext, recording: number) => number;

/** Turns recording off: the open recording closes, a run of it still running is cut (recording#D4). */
function stop(
	context: InstanceContext,
	cutRunning: CutRunning,
): { recording: RecordingRecord; cut: number } | undefined {
	const { records } = context;
	const open = records.recordings.current();
	if (!open) {
		syncFlag(records);
		return undefined;
	}
	const cut = cutRunning(context, open.id);
	const closed = records.recordings.stop() ?? open;
	syncFlag(records);
	records.activity.add({
		kind: "event",
		act: true,
		text: `recording stopped in ${checkoutWordsOf(records)}: ${closed.runCount} run${closed.runCount === 1 ? "" : "s"} kept${cut ? `, ${cut} cut by stop` : ""}; nothing new is kept`,
	});
	return { recording: closed, cut };
}

/**
 * Why the hook keeps no store while recording, when it cannot (its flag and hook.json kept current on the way): this
 * checkout's, and each other recording checkout's by its name, its server's lines landing in the same records (V1-28).
 */
const storeIdleOf = (records: Records): string | undefined => {
	const idle = RecordsOf.everyCheckout(records).flatMap((each) => {
		const why = each.recordings.current() ? syncFlag(each) : undefined;
		if (!why) return [];
		return each.project.folder === records.project.folder
			? [why]
			: [`in ${checkoutWordsOf(each)}: ${why}`];
	});
	return idle.length ? idle.join("; ") : undefined;
};

/** The brief's line (recording#D1): on since when, and why the hook keeps no store when it cannot; or off with what to do. */
function briefLine(records: Records, idle = storeIdleOf(records)): string {
	const open = records.recordings.current();
	const idleWords = idle ? ` · store capture idle: ${idle}` : "";
	return open
		? `recording: on (${nameOf(open)}, since ${localTimeOf(open.startedAt)})${idleWords}`
		: `recording: off · nothing new is kept · ask the human to press Record on the page, or, with their words: ${RECORD_ON_LINE}${idleWords}`;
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
		`${started.graphId}/thread:${started.threadId}  started on its server, not kept: recording: off; what it costs counts on the budget all the same\nask the human to press Record on the page, or: ${RECORD_ON_LINE}`,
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
	return `${recording.live ? "● " : "  "}${recording.name}  ${localTimeOf(recording.startedAt)}${recording.endedAt ? `-${localTimeOf(recording.endedAt)}` : recording.onHold ? " (on hold: its checkout stopped)" : " (recording)"} · ${recording.runCount} run${recording.runCount === 1 ? "" : "s"} · ${recording.graphs.join(", ") || "no graph yet"} · ${sizeWords(recording.bytes)}${recording.cut ? ` · ${recording.cut} cut by stop` : ""}`;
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
	const recording = summaries(context.records, context.checkouts).find(
		(each) => each.id === id,
	);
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
				lines.push(
					`      ${run.name} ${localSecondsOf(run.startedAt)} ${shownStatusOf(run)} ${run.calls} call${run.calls === 1 ? "" : "s"}${run.startedAtNode ? ` (at ${run.startedAtNode})` : ""}${code && ` ${code}`}${run.nodes ? ` [${nodePathOf(run.nodes)}]` : ""}`,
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
	(cutRunning: CutRunning): VerbHandler<Records> =>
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
			const ok =
				typeof request.flags.ok === "string" ? request.flags.ok.trim() : "";
			if (!ok)
				return refused(
					context,
					"record",
					"recording is the person's switch: --ok '<their words>' quotes their yes",
					[RECORD_ON_LINE],
				);
			const opened = start(context);
			return answerOf(
				context,
				"record",
				`recording: on (${nameOf(opened)}, since ${localTimeOf(opened.startedAt)}) · every run of this checkout is kept until: gbench record off`,
				[gbenchLine("record", "off")],
				EXIT.done,
				{ recording: switchOf(context.records) },
			);
		}
		if (which === "off") {
			const stopped = stop(context, cutRunning);
			return answerOf(
				context,
				"record",
				stopped
					? `recording: off · ${nameOf(stopped.recording)} kept ${stopped.recording.runCount} run${stopped.recording.runCount === 1 ? "" : "s"}${stopped.cut ? `, ${stopped.cut} cut by stop` : ""}`
					: "recording: off (it was not on)",
				[RECORD_ON_LINE],
				EXIT.done,
				{ recording: switchOf(context.records) },
			);
		}
		const recordings = summaries(context.records, context.checkouts);
		const storeIdle = storeIdleOf(context.records);
		return answerOf(
			context,
			"record",
			[
				briefLine(context.records, storeIdle),
				...poolLines(context.records),
				...(recordings.length ? ["recordings, newest first:"] : []),
				...recordings.map(recordingLine),
			].join("\n"),
			[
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
	checkoutWordsOf,
	keepHookSettings,
	writeHookSettings,
	tagEntries,
	poolGraphsOf,
	summaries,
	start,
	stop,
	syncFlag,
	briefLine,
	storeIdleOf,
	notRecordedAnswer,
};
