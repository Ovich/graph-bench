// The Client's three lists as rows (one-design#D3, #D14): IN, OUT and the output, each row addressed as `show` addresses
// it, and the one filter over their kinds, mismatches, text and payloads.
import {
	byOrder,
	type ClientMatch,
	type ClientReading,
	isJoined,
	placedOutOf,
	type RangeClient,
	type RangeRun,
} from "@graph-bench/contracts";
import { matchesFilter } from "../lib/tool-page";

type ListName = "in" | "out" | "output";

export interface ClientListRow {
	/** Unique in the page: `in-1`, `out-3`, `output`. */
	id: string;
	list: ListName;
	/** Position in its list, 1-based. */
	number: number;
	/** Seconds from the run's start to the row's first event, when it was received live. */
	atSeconds?: number;
	node: string;
	/** Counted in its own graph: in a subgraph's namespace, the subgraph's. */
	step: number | null;
	namespace?: string;
	kind: string;
	summary: string;
	/** A joined text row: how many events it holds. */
	fragments?: number;
	/** A step row that folds identical consecutive events: how many. */
	repeats?: number;
	payload: unknown;
	/** `<graph>/<run>/client/out/<n>`: the address `show` takes. */
	address: string;
	/** A `change` row's state write; null when it has none. */
	match: ClientMatch | null;
	mismatch?: string;
	/** The channel a mismatch looked for: "no write of <channel> in this run". */
	looked?: string;
}

/** What a mismatch says it looked for. */
export const mismatchWordsOf = (row: {
	mismatch?: string;
	looked?: string;
}): string =>
	row.looked ? `no write of ${row.looked} in this run` : (row.mismatch ?? "");

interface ClientLists {
	in: ClientListRow[];
	out: ClientListRow[];
	output: ClientListRow | null;
}

const OUTPUT_ROW_ID = "output";

export function listsOf(
	reading: ClientReading,
	run: { graphId: string; name: string },
): ClientLists {
	const base = `${run.graphId}/${run.name}/client`;
	return {
		in: reading.in.map((given, index) => ({
			id: `in-${index + 1}`,
			list: "in",
			number: index + 1,
			node: "__start__",
			step: null,
			kind: given.kind,
			summary: oneLineOf(given.value),
			payload: given.value,
			address: `${base}/in/${index + 1}`,
			match: null,
		})),
		out: reading.out.map((event) => ({
			id: `out-${event.n}`,
			list: "out",
			number: event.n,
			...(event.atSeconds === undefined ? {} : { atSeconds: event.atSeconds }),
			node: event.node,
			step: event.step,
			namespace: event.namespace,
			kind: event.kind,
			summary: event.summary,
			...(event.fragments === undefined ? {} : { fragments: event.fragments }),
			...(event.repeats === undefined ? {} : { repeats: event.repeats }),
			payload: event.payload,
			address: `${base}/out/${event.n}`,
			match: event.match,
			...(event.mismatch === undefined ? {} : { mismatch: event.mismatch }),
			...(event.looked === undefined ? {} : { looked: event.looked }),
		})),
		output:
			reading.output === null
				? null
				: {
						id: OUTPUT_ROW_ID,
						list: "output",
						number: 1,
						node: "—",
						step: null,
						kind: "output",
						summary: Object.keys(reading.output).join(", "),
						payload: reading.output,
						address: `${base}/output`,
						match: null,
					},
	};
}

/** A value on one line, cut. */
function oneLineOf(value: unknown): string {
	const text = typeof value === "string" ? value : JSON.stringify(value);
	const flat = (text ?? "").replace(/\s+/g, " ");
	return flat.length > 120 ? `${flat.slice(0, 119)}…` : flat;
}

/** A row among a range's: its id its address, its times on the outermost run's clock. */
export interface RangeEventRow extends ClientListRow {
	/** The run it is of: the outermost, or one that run called. */
	of: { graphId: string; name: string };
	/** That one's graph, where another's run called it. */
	calledGraph?: string;
}

/** `intake/r812` in its parts; a graph's id may hold a `/`. */
const runOfAddress = (address: string) => ({
	graphId: address.slice(0, address.lastIndexOf("/")),
	name: address.slice(address.lastIndexOf("/") + 1),
});

/** A run's rows with those of the runs it called, each at its time: its own input first, its own output last. */
export function eventsOfRun(
	run: RangeRun,
	readings: RangeClient[],
): RangeEventRow[] {
	const from = Date.parse(run.startedAt);
	const placed = readings.flatMap((reading) => {
		const called = reading.nestedRun;
		const of = called ? runOfAddress(called) : run;
		const later = (Date.parse(reading.startedAt) - from) / 1000;
		const ended = reading.endedAt
			? (Date.parse(reading.endedAt) - from) / 1000
			: Number.POSITIVE_INFINITY;
		const out = placedOutOf(run, reading);
		const lists = listsOf(
			{ ...reading, out: out.map(({ event }) => event) },
			of,
		);
		const at = (row: ClientListRow, order: number, seconds?: number) => ({
			order,
			row: {
				...row,
				...(seconds !== undefined &&
					Number.isFinite(seconds) && { atSeconds: seconds }),
				id: row.address,
				of: { graphId: of.graphId, name: of.name },
				...(called && { calledGraph: of.graphId }),
			} satisfies RangeEventRow,
		});
		return [
			...lists.in.map((row) =>
				at(row, called ? later : Number.NEGATIVE_INFINITY, later),
			),
			...lists.out.map((row, n) => at(row, out[n]?.order ?? later)),
			...(lists.output
				? [at(lists.output, called ? ended : Number.POSITIVE_INFINITY, ended)]
				: []),
		];
	});
	return placed.sort(byOrder).map(({ row }) => row);
}

interface ClientFilter {
	kinds: ReadonlySet<string>;
	mismatchOnly: boolean;
	query: string;
}

const payloadTextOf = (row: ClientListRow): string =>
	JSON.stringify(row.payload ?? null);

export function isShown(
	row: ClientListRow & { calledGraph?: string },
	filter: ClientFilter,
): boolean {
	if (filter.kinds.size > 0 && !filter.kinds.has(row.kind)) return false;
	if (filter.mismatchOnly && row.mismatch === undefined) return false;
	return matchesFilter(
		filter.query,
		`${row.calledGraph ?? ""}.${row.node}`,
		`${row.kind} ${row.summary}`,
		row.address,
		payloadTextOf(row),
	);
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** What a `change` names: its `channel` field, else the payload's first key (one-design#D4). */
export function changeTargetOf(payload: unknown): string {
	if (!isRecord(payload)) return "—";
	return typeof payload.channel === "string"
		? payload.channel
		: (Object.keys(payload)[0] ?? "—");
}

/** `+4.09s` from the run's start; "—" for an event that was replayed, with no arrival time. */
export const offsetOf = (atSeconds: number | undefined): string =>
	atSeconds === undefined ? "—" : `+${atSeconds.toFixed(2)}s`;

/** Each row's time since the one before it in the whole list; absent after a joined row, where it is not known. */
export function sinceBeforeOf(out: ClientListRow[]): Map<string, number> {
	const since = new Map<string, number>();
	const timed = out.filter((row) => row.atSeconds !== undefined);
	for (const [index, row] of timed.entries()) {
		const before = timed[index - 1];
		if (before && !isJoined(before))
			since.set(row.id, (row.atSeconds ?? 0) - (before.atSeconds ?? 0));
	}
	return since;
}
