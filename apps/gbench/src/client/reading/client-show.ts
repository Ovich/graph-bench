// `gbench show <run> --client` (one-design#D5): a run's IN, OUT and output as an agent reads them, bounded, with the
// `next:` lines that narrow to a kind or open one event whole.
import { EXIT, eventCountOf, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../../lib/command-lines";
import { answerOf, refused } from "../../lib/verb-answers";
import type { RecordsReader } from "../../records/reader";
import { readClient } from "./client-reading";
import type { ClientOut, ClientReading } from "./client-types";

type ClientContext = { records: RecordsReader };
type RunRef = { graphId: string; name: string };

/** The text a `--client` answer holds at most (one-design#D5). */
const CLIENT_SHOW_CHARS = 16_000;
/** A value on one line of IN or of the output, cut; `--json` and `client/out/<n>` give it whole. */
const VALUE_LINE_CHARS = 400;
/** The most runs of a graph scanned for the runs of one thread. */
const RUNS_ON_THREAD_MAX = 10_000;

interface ClientShowOptions {
	/** `--kind a,b`: only the out rows of these kinds. */
	kinds?: string[];
	/** `--max <tokens>` as characters; else the default bound. */
	maxChars?: number;
}

const addressOf = (run: RunRef): string => `${run.graphId}/${run.name}`;

const oneLine = (value: unknown, most: number): string => {
	const flat = (typeof value === "string" ? value : JSON.stringify(value))
		.replace(/\s+/g, " ")
		.trim();
	return flat.length > most ? `${flat.slice(0, most - 1)}…` : flat;
};

const clockOf = (seconds: number | undefined): string =>
	seconds === undefined ? "—" : `+${seconds.toFixed(2)}s`;

function outLine(row: ClientOut): string {
	const link = row.match
		? `→ state write ${row.match.channel}@${row.match.step}`
		: row.mismatch
			? row.looked
				? `⚠ no write of ${row.looked} in this run`
				: "⚠ no state write"
			: "";
	return [
		`  ${row.n}`,
		clockOf(row.atSeconds),
		`${row.node}@${row.step}`,
		row.kind +
			(row.fragments ? ` ×${row.fragments}` : "") +
			(row.repeats ? ` ×${row.repeats}` : ""),
		row.summary,
		link,
	]
		.filter((part) => part !== "")
		.join("  ");
}

/** The kinds the out rows have, in first-seen order, with how many rows each. */
function kindsOf(rows: ClientOut[]): Map<string, number> {
	const kinds = new Map<string, number>();
	for (const row of rows) kinds.set(row.kind, (kinds.get(row.kind) ?? 0) + 1);
	return kinds;
}

/** One run's sections: the lines IN, OUT and output, and the out rows they show. */
function sectionsOf(
	run: RunRef,
	reading: ClientReading,
	shown: ClientOut[],
): string[] {
	const channels = Object.entries(reading.output ?? {});
	return [
		`${addressOf(run)}  input · custom stream events · output`,
		"IN",
		...(reading.in.length
			? reading.in.map(
					(given) =>
						`  ${given.kind}  ${oneLine(given.value, VALUE_LINE_CHARS)}`,
				)
			: ["  nothing recorded"]),
		`OUT  ${outCountWords(shown, reading.out)}`,
		...(shown.length
			? shown.map((row) => outLine(row))
			: ["  no custom stream events"]),
		"output",
		...(channels.length
			? channels.map(
					([channel, value]) =>
						`  ${channel}  ${oneLine(value, VALUE_LINE_CHARS)}`,
				)
			: ["  no final values recorded"]),
	];
}

/** `312 events in 35 rows`; of a filtered view, `12 of 312 events in 3 of 35 rows`. */
function outCountWords(shown: ClientOut[], all: ClientOut[]): string {
	return shown.length === all.length
		? `${eventCountOf(all)} events in ${all.length} rows`
		: `${eventCountOf(shown)} of ${eventCountOf(all)} events in ${shown.length} of ${all.length} rows`;
}

/** The lines kept under the bound, at a line boundary, and how many were left. */
function lineBounded(
	lines: string[],
	most: number,
): { kept: string[]; left: number } {
	let used = 0;
	let kept = 0;
	for (const line of lines) {
		if (kept > 0 && used + line.length + 1 > most) break;
		used += line.length + 1;
		kept++;
	}
	return { kept: lines.slice(0, kept), left: lines.length - kept };
}

/** The out rows of the kinds asked for, or the refusal naming the kinds the run has. */
function rowsOfKinds(
	context: ClientContext,
	run: RunRef,
	reading: ClientReading,
	kinds: string[] | undefined,
): ClientOut[] | VerbAnswer {
	if (!kinds?.length) return reading.out;
	const have = kindsOf(reading.out);
	const unknown = kinds.filter((kind) => !have.has(kind));
	if (unknown.length === 0)
		return reading.out.filter((row) => kinds.includes(row.kind));
	return refused(
		context,
		"client",
		`${addressOf(run)} has no custom event of kind ${unknown.join(", ")}${have.size ? `; its kinds: ${[...have.keys()].join(", ")}` : "; it has no custom events"}`,
		[gbenchLine("show", addressOf(run), "--client")],
	);
}

function notRecorded(context: ClientContext, run: RunRef): VerbAnswer {
	return refused(context, "client", `no run ${addressOf(run)}`, [
		"gbench show '@interrupted'",
	]);
}

/** `show <graph>/<run> --client [--kind <k,…>]` (one-design#D5). */
export function showClientOfRun(
	context: ClientContext,
	run: RunRef,
	options: ClientShowOptions = {},
): VerbAnswer {
	const reading = readClient(context, run);
	if (!reading) return notRecorded(context, run);
	return showClientOfRuns(context, [{ run, reading }], options, {
		about: addressOf(run),
	});
}

/** `show <graph>/thread:<id> --client`: each run of the thread in its order, oldest first (one-design#D5). */
export function showClientOfThread(
	context: ClientContext,
	thread: { graphId: string; threadId: string },
	options: ClientShowOptions = {},
): VerbAnswer {
	const runs = context.records.runs
		.list({ graphId: thread.graphId, limit: RUNS_ON_THREAD_MAX })
		.filter((row) => row.threadId === thread.threadId)
		.sort((left, right) => left.startedAt.localeCompare(right.startedAt));
	const about = `${thread.graphId}/thread:${thread.threadId}`;
	if (runs.length === 0)
		return refused(context, "client", `no run on thread ${about}`, [
			gbenchLine("show", thread.graphId),
		]);
	const read = runs.flatMap((row) => {
		const reading = readClient(context, row);
		return reading ? [{ run: row, reading }] : [];
	});
	return showClientOfRuns(context, read, options, { about, thread: true });
}

function showClientOfRuns(
	context: ClientContext,
	read: { run: RunRef; reading: ClientReading }[],
	options: ClientShowOptions,
	where: { about: string; thread?: boolean },
): VerbAnswer {
	const picked: { run: RunRef; reading: ClientReading; shown: ClientOut[] }[] =
		[];
	for (const { run, reading } of read) {
		const shown = rowsOfKinds(context, run, reading, options.kinds);
		if (!Array.isArray(shown)) return shown;
		picked.push({ run, reading, shown });
	}
	const lines = picked.flatMap(({ run, reading, shown }) =>
		sectionsOf(run, reading, shown),
	);
	const { kept, left } = lineBounded(
		lines,
		options.maxChars ?? CLIENT_SHOW_CHARS,
	);
	const next = nextLinesOf(picked, where.thread === true, left > 0);
	const text = [
		...kept,
		...(left > 0
			? [
					`… ${left} more line${left === 1 ? "" : "s"}: narrow with --kind, or open an event whole, or --json`,
				]
			: []),
		`address: gbench://${context.records.project.name}/${where.about}`,
	].join("\n");
	const answer = answerOf(
		context,
		"client",
		text,
		next,
		EXIT.done,
		where.thread
			? {
					runs: picked.map(({ run, reading, shown }) => ({
						run: addressOf(run),
						in: reading.in,
						out: shown,
						output: reading.output,
					})),
				}
			: {
					in: picked[0]?.reading.in,
					out: picked[0]?.shown,
					output: picked[0]?.reading.output,
				},
	);
	return {
		...answer,
		address: `gbench://${context.records.project.name}/${where.about}`,
		truncated: left > 0,
	};
}

/** What to read next: a kind of the run, or an event whole; a thread's runs one by one. */
function nextLinesOf(
	picked: { run: RunRef; reading: ClientReading }[],
	thread: boolean,
	cut: boolean,
): string[] {
	if (thread)
		return picked
			.filter(({ reading }) => reading.out.length > 0)
			.map(({ run }) => gbenchLine("show", addressOf(run), "--client"));
	const only = picked[0];
	if (!only) return [];
	const address = addressOf(only.run);
	const kinds = [...kindsOf(only.reading.out).keys()];
	const first = only.reading.out[0];
	return [
		...(cut || kinds.length > 1
			? kinds.map((kind) =>
					gbenchLine("show", address, "--client", "--kind", kind),
				)
			: []),
		...(first ? [gbenchLine("show", `${address}/client/out/${first.n}`)] : []),
	];
}

/** `show <graph>/<run>/client/out/<n>`: one out row whole, its payload as the stream gave it. */
export function showClientOut(
	context: ClientContext,
	run: RunRef,
	given: string,
): VerbAnswer {
	const reading = readClient(context, run);
	if (!reading) return notRecorded(context, run);
	const address = addressOf(run);
	const row = /^\d+$/.test(given)
		? reading.out.find((each) => each.n === Number(given))
		: undefined;
	if (!row)
		return refused(
			context,
			"client",
			`${address} has ${reading.out.length} custom events: client/out/<n> takes 1 to ${reading.out.length}, not ${given}`,
			[gbenchLine("show", address, "--client")],
		);
	const body = JSON.stringify(row.payload, null, 2) ?? "null";
	const cut = body.length > CLIENT_SHOW_CHARS;
	const text = [
		outLine(row).trim(),
		cut
			? `${body.slice(0, CLIENT_SHOW_CHARS)}\n… cut: --json gives it whole`
			: body,
		`address: gbench://${context.records.project.name}/${address}/client/out/${row.n}`,
	].join("\n");
	const next = [
		gbenchLine("show", address, "--client", "--kind", row.kind),
		...(row.match
			? [gbenchLine("show", address, "--state", "--node", row.node)]
			: []),
	];
	return {
		...answerOf(context, "client-event", text, next, EXIT.done, row),
		address: `gbench://${context.records.project.name}/${address}/client/out/${row.n}`,
		truncated: cut,
	};
}
