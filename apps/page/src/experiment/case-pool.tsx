// The recorded cases, by served graph (store-capture §3a, prototype setup-progress): the pool an experiment chooses from, filling
// while recording is on. A row a graph: how many recorded, when last, how many stale; pressed, its tags, whatever their keys, and
// where its cases came from. With none recorded, what to do next.
import {
	type PoolGraph,
	type RecordingSwitch,
	unkeptWordsOf,
} from "@graph-bench/contracts";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { sinceWords } from "../lib/local-time";
import { useExperimentsInstance } from "./instance-context";
import { lastWordsOf } from "./verdict-figures";
import "./case-pool.css";

/** A key's values shown, the most kept first; the rest counted. */
const MOST_VALUES = 12;

/** `empty 5`, or `1: 10` where the value is a number. */
const valueWords = (value: string) =>
	/^\d+$/.test(value) ? `${value}:` : value;

function TagValues(props: { name: string; values: Record<string, number> }) {
	const byCount = Object.entries(props.values).sort(
		([, one], [, other]) => other - one,
	);
	const hidden = byCount.length - MOST_VALUES;
	return (
		<>
			<dt>{props.name}</dt>
			<dd>
				{byCount.slice(0, MOST_VALUES).map(([value, count]) => (
					<span
						key={value}
						className={count ? "pool-value" : "pool-value zero"}
					>
						{valueWords(value)} <b>{count}</b>
					</span>
				))}
				{hidden > 0 && <span className="pool-faint">+{hidden} more</span>}
			</dd>
		</>
	);
}

const fromWords = ({ from, inside }: PoolGraph) =>
	[
		from.app > 0 && `app ${from.app}`,
		from.server > 0 && `server ${from.server}`,
		(from.seeded ?? 0) > 0 && `seeded ${from.seeded}`,
		inside && `inside ${inside}`,
	]
		.filter(Boolean)
		.join(" · ");

/** Under a graph's line once pressed: every tag with its counts, then where its cases came from. */
export function PoolDetail({ graph }: { graph: PoolGraph }) {
	const tags = Object.entries(graph.tags);
	return (
		<div className="pool-detail" data-component="PoolDetail">
			{tags.length === 0 && <span className="pool-faint">no tags</span>}
			<dl>
				{tags.map(([key, values]) => (
					<TagValues key={key} name={key} values={values} />
				))}
				<dt>from</dt>
				<dd>{fromWords(graph)}</dd>
			</dl>
		</div>
	);
}

interface PoolLine {
	graph: PoolGraph;
	isNested: boolean;
}

/**
 * The graphs that hold the most cases first, one that ran inside another under it, however deep, once; one whose outer
 * graph is not served stands on its own.
 */
export function poolLinesOf(pool: readonly PoolGraph[]): PoolLine[] {
	const byKept = pool.toSorted((one, other) => other.kept - one.kept);
	const placed = new Set<string>();
	const linesFrom = (graph: PoolGraph, isNested: boolean): PoolLine[] => {
		if (placed.has(graph.graph)) return [];
		placed.add(graph.graph);
		return [
			{ graph, isNested },
			...byKept
				.filter(({ inside }) => inside === graph.graph)
				.flatMap((each) => linesFrom(each, true)),
		];
	};
	const served = new Set(pool.map(({ graph }) => graph));
	const outermost = byKept.filter(
		({ inside }) => inside === undefined || !served.has(inside),
	);
	// after them, any that name each other as the outer one
	return [...outermost, ...byKept].flatMap((each) => linesFrom(each, false));
}

const columns = (now: number): GridColumn<PoolLine>[] => [
	{
		key: "graph",
		head: "Graph",
		isKey: true,
		// a name whole, on a second line where it must (T127, V2-12)
		isRead: true,
		givesWay: 1,
		least: 140,
		most: 480,
		cell: ({ graph: { graph, kept }, isNested }) => (
			<span
				className={`pool-name${isNested ? " nested" : ""}${kept ? " opens" : ""}`}
			>
				<code className={kept ? undefined : "pool-faint"}>{graph}</code>
			</span>
		),
	},
	{
		key: "kept",
		head: "Recorded",
		title: "Entries: an identical input with an identical seed is one",
		holds: "num",
		width: 84,
		cell: ({ graph: { kept } }) => (
			<b className={kept ? "pool-kept" : "pool-kept pool-faint"}>{kept}</b>
		),
	},
	{
		key: "last",
		head: "Last recorded",
		holds: "num",
		width: 100,
		cell: ({ graph: { lastKept } }) =>
			lastKept && (
				<span className="pool-faint">{lastWordsOf(lastKept, now)}</span>
			),
	},
	{
		key: "stale",
		cell: ({ graph: { stale } }) =>
			stale > 0 && (
				<span
					className="pool-stale"
					title="Recorded before the graph's data changed shape: never replayed"
				>
					{stale} stale
				</span>
			),
	},
];

/** No case recorded yet: recording off, or on with nothing recorded; each says what to do. */
function PoolEmpty(props: {
	recording?: RecordingSwitch;
	now: number;
	pool: readonly PoolGraph[];
}) {
	const { recording } = props;
	// T51: runs there are, none a case: how many, and why, never "nothing recorded yet"
	const unkept = props.pool.flatMap(({ graph, unkept }) =>
		unkept ? [`${graph}: ${unkeptWordsOf(unkept)}`] : [],
	);
	return (
		<div className="xp-empty pool-empty" data-component="PoolEmpty">
			{recording?.on ? (
				<>
					<b>
						Recording for {sinceWords(recording.since, props.now)} ·{" "}
						{unkept.length ? unkept.join(" · ") : "nothing recorded yet"}
					</b>
					<span>
						Use your app, started through the bench by your agent, or run a
						graph on its server: each run is recorded.
					</span>
				</>
			) : (
				<>
					<b>Nothing recorded yet: recording is off</b>
					<span>
						Press <span className="pool-word">record</span>, or ask your agent.
						Then each run of your graphs is recorded, from your app started
						through the bench or from a graph server.
					</span>
				</>
			)}
		</div>
	);
}

export function CasePool(props: {
	pool: readonly PoolGraph[];
	/** The Record switch; read from the instance when not given. */
	recording?: RecordingSwitch;
	now?: number;
}) {
	const instance = useExperimentsInstance();
	const recording = props.recording ?? instance?.recording;
	const now = props.now ?? Date.now();
	return (
		<section className="pool" data-component="CasePool" data-testid="case-pool">
			<h2 className="xp-section">
				Recorded cases{" "}
				<small>
					real inputs and outputs recorded from your runs; experiments replay
					some of them
				</small>
			</h2>
			{props.pool.some(({ kept }) => kept > 0) ? (
				<DataGrid
					component="CasePoolGrid"
					label="recorded cases"
					columns={columns(now)}
					groups={[{ rows: poolLinesOf(props.pool) }]}
					keyOf={({ graph }) => graph.graph}
					rowOf={({ graph }) => ({
						testId: `pool-row-${graph.graph}`,
						...(graph.kept > 0 ? { more: <PoolDetail graph={graph} /> } : {}),
					})}
				/>
			) : (
				<PoolEmpty recording={recording} now={now} pool={props.pool} />
			)}
		</section>
	);
}
