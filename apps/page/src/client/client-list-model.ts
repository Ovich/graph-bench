// The Client's three lists as rows (one-design#D3, #D14): IN, OUT and the output, each row addressed as `show` addresses
// it, and the one filter over their kinds, mismatches, text and payloads.
import type {
	ClientMatch,
	ClientReading,
	RangeClient,
	RangeRun,
} from "@graph-bench/contracts";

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
		const lists = listsOf(reading, of);
		// an event with no time stands after the one before it
		let order = called ? later : Number.NEGATIVE_INFINITY;
		const at = (row: ClientListRow, order: number) => {
			const { atSeconds } = row;
			return {
				order,
				row: {
					...row,
					id: row.address,
					of: { graphId: of.graphId, name: of.name },
					...(called && { calledGraph: of.graphId }),
					...(atSeconds !== undefined && { atSeconds: atSeconds + later }),
				} satisfies RangeEventRow,
			};
		};
		return [
			...lists.in.map((row) => at(row, order)),
			...lists.out.map((row) => {
				if (row.atSeconds !== undefined) order = row.atSeconds + later;
				return at(row, order);
			}),
			...(lists.output
				? [at(lists.output, called ? ended : Number.POSITIVE_INFINITY)]
				: []),
		];
	});
	return placed
		.sort((one, other) =>
			one.order === other.order ? 0 : one.order - other.order,
		)
		.map(({ row }) => row);
}

interface ClientFilter {
	kinds: ReadonlySet<string>;
	mismatchOnly: boolean;
	query: string;
}

/** The kinds the OUT rows have, in the order each first appears, with how many rows. */
export function kindCountsOf(
	out: ClientListRow[],
): { kind: string; count: number }[] {
	const counts = new Map<string, number>();
	for (const row of out) counts.set(row.kind, (counts.get(row.kind) ?? 0) + 1);
	return [...counts].map(([kind, count]) => ({ kind, count }));
}

const payloadTextOf = (row: ClientListRow): string =>
	JSON.stringify(row.payload ?? null).toLowerCase();

export function isShown(row: ClientListRow, filter: ClientFilter): boolean {
	if (filter.kinds.size > 0 && !filter.kinds.has(row.kind)) return false;
	if (filter.mismatchOnly && row.mismatch === undefined) return false;
	const typed = filter.query.trim().toLowerCase();
	if (!typed) return true;
	const own = [row.node, row.kind, row.summary, row.address]
		.join(" ")
		.toLowerCase();
	return own.includes(typed) || payloadTextOf(row).includes(typed);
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

/** A row of several events says when its first came, not its last: how long after it the next one came is not known. */
export const isJoined = (row: ClientListRow): boolean =>
	(row.fragments ?? 1) > 1 || row.repeats !== undefined;

interface Silence<Row> {
	row: Row;
	seconds: number;
}

/**
 * The longest time with nothing received, when it is known: the times between single events are; after a joined row the
 * time is at most the distance to its first piece. While any such distance is longer, no longest is stated.
 */
export function longestSilenceOf<Row extends ClientListRow>(
	out: Row[],
): Silence<Row> | undefined {
	const timed = out.filter((row) => row.atSeconds !== undefined);
	let known: Silence<Row> | undefined;
	let unknown = 0;
	for (const [index, row] of timed.entries()) {
		const before = timed[index - 1];
		if (!before) continue;
		const seconds = (row.atSeconds ?? 0) - (before.atSeconds ?? 0);
		if (isJoined(before)) unknown = Math.max(unknown, seconds);
		else if (seconds > (known?.seconds ?? 0)) known = { row, seconds };
	}
	return known && known.seconds >= unknown ? known : undefined;
}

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
