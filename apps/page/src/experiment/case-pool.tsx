// The cases kept, by served graph (store-capture §3a, prototype setup-progress): the pool an experiment chooses from, filling
// while recording is on. A row a graph: how many kept, from the app or a graph server, its tags by key, how many stale, the
// last kept. With none kept, what to do next.
import {
	type PoolGraph,
	type RecordingSwitch,
	unkeptWordsOf,
} from "@graph-bench/contracts";
import { useEffect, useRef, useState } from "react";
import { DataGrid, type GridColumn } from "../lib/data-grid";
import { sinceWords } from "../lib/local-time";
import { useExperimentsInstance } from "./instance-context";
import { lastWordsOf } from "./verdict-figures";
import "./case-pool.css";

/** How long a count that grew says by how much. */
const GREW_MS = 1_500;
/** Tag keys shown before the rest are asked for. */
const FIRST_KEYS = 2;

/** By how much each graph's count grew since the last read, for a moment. */
function useGrowth(pool: readonly PoolGraph[]): Record<string, number> {
	const seen = useRef<Record<string, number>>(undefined);
	const [grown, setGrown] = useState<Record<string, number>>({});
	const counts = pool.map(({ graph, kept }) => `${graph}:${kept}`).join(" ");
	// biome-ignore lint/correctness/useExhaustiveDependencies: the counts say all the pool's change it reacts to
	useEffect(() => {
		const before = seen.current;
		seen.current = Object.fromEntries(
			pool.map((each) => [each.graph, each.kept]),
		);
		if (!before) return;
		const added = Object.fromEntries(
			pool.flatMap(({ graph, kept }) =>
				kept > (before[graph] ?? 0)
					? [[graph, kept - (before[graph] ?? 0)]]
					: [],
			),
		);
		if (Object.keys(added).length === 0) return;
		setGrown(added);
		const timer = setTimeout(() => setGrown({}), GREW_MS);
		return () => clearTimeout(timer);
	}, [counts]);
	return grown;
}

/** `empty 5`, or `1: 10` where the value is a number. */
const valueWords = (value: string) =>
	/^\d+$/.test(value) ? `${value}:` : value;

/** A line per key, its values with their counts; past the first two, the rest on a press. */
function TagLines({ tags }: Pick<PoolGraph, "tags">) {
	const [isAll, setAll] = useState(false);
	const keys = Object.entries(tags);
	if (keys.length === 0) return <span className="pool-faint">no tags</span>;
	const shown = isAll ? keys : keys.slice(0, FIRST_KEYS);
	const hidden = keys.length - FIRST_KEYS;
	return (
		<span className="pool-tags">
			{shown.map(([key, values]) => (
				<span key={key} className="pool-key">
					<span>{key}</span>
					<span>
						{Object.entries(values).map(([value, count]) => (
							<span
								key={value}
								className={count ? "pool-value" : "pool-value zero"}
								title={`${count} kept with ${key}:${value}`}
							>
								{valueWords(value)}
								<b>{count}</b>
							</span>
						))}
					</span>
				</span>
			))}
			{hidden > 0 && (
				<button
					type="button"
					className="pool-more"
					aria-expanded={isAll}
					onClick={() => setAll(!isAll)}
				>
					{isAll ? "fewer" : `+${hidden} key${hidden > 1 ? "s" : ""}`}
				</button>
			)}
		</span>
	);
}

const fromWords = ({ from, inside }: PoolGraph) =>
	[
		from.app > 0 && `app ${from.app}`,
		from.server > 0 && `server ${from.server}`,
		inside && `inside ${inside}`,
	]
		.filter(Boolean)
		.join(" · ");

const columns = (
	now: number,
	grown: Record<string, number>,
): GridColumn<PoolGraph>[] => [
	{
		key: "graph",
		head: "Graph",
		isKey: true,
		stays: true,
		cell: ({ graph, kept }) => (
			<code className={kept ? undefined : "pool-faint"}>{graph}</code>
		),
	},
	{
		key: "kept",
		head: "Kept",
		title: "Entries: an identical input with an identical seed is one",
		holds: "num",
		width: 84,
		cell: ({ graph, kept }) => (
			<span className="pool-kept">
				<span className="pool-grew">
					{grown[graph] ? `+${grown[graph]}` : ""}
				</span>
				<b className={kept ? undefined : "pool-faint"}>{kept}</b>
			</span>
		),
	},
	{
		key: "from",
		head: "From",
		givesWay: 1,
		least: 60,
		most: 200,
		cell: (graph) =>
			graph.kept ? (
				<span title={fromWords(graph)}>{fromWords(graph)}</span>
			) : (
				<span className="pool-faint">none kept</span>
			),
	},
	{
		key: "tags",
		head: "Tags",
		isRead: true,
		// the room left over: Stale and Last kept end where the experiments above end
		fills: true,
		least: 240,
		cell: ({ tags, kept }) => kept > 0 && <TagLines tags={tags} />,
	},
	{
		key: "stale",
		head: "Stale",
		title: "Recorded before the graph's data changed shape: never replayed",
		holds: "num",
		givesWay: 2,
		least: 48,
		cell: ({ stale, kept }) =>
			kept > 0 && (
				<span className={stale ? undefined : "pool-faint"}>{stale || "–"}</span>
			),
	},
	{
		key: "last",
		head: "Last kept",
		holds: "num",
		givesWay: 1,
		least: 64,
		cell: ({ lastKept }) =>
			lastKept && (
				<span className="pool-faint">{lastWordsOf(lastKept, now)}</span>
			),
	},
];

/** No case kept yet: recording off, or on with nothing kept; each says what to do. */
function PoolEmpty(props: {
	recording?: RecordingSwitch;
	now: number;
	pool: readonly PoolGraph[];
}) {
	const { recording } = props;
	// T51: runs there are, none a case: how many, and why, never "no run kept yet"
	const unkept = props.pool.flatMap(({ graph, unkept }) =>
		unkept ? [`${graph}: ${unkeptWordsOf(unkept)}`] : [],
	);
	return (
		<div className="xp-empty pool-empty" data-component="PoolEmpty">
			{recording?.on ? (
				<>
					<b>
						Recording for {sinceWords(recording.since, props.now)} ·{" "}
						{unkept.length ? unkept.join(" · ") : "no run kept yet"}
					</b>
					<span>
						Use your app, started through the bench by your agent, or run a
						graph on its server: each run is kept.
					</span>
				</>
			) : recording?.partly ? (
				<PartlyRecording partly={recording.partly} />
			) : (
				<>
					<b>Nothing kept yet: recording is off</b>
					<span>
						Press <span className="pool-word">record</span>, or ask your agent.
						Then each run of your graphs is kept, from your app started through
						the bench or from a graph server.
					</span>
				</>
			)}
		</div>
	);
}

/** Some checkouts in use record, others not (T26): the same truth as the rail's "recording 2 of 3", each named. */
function PartlyRecording({
	partly,
}: {
	partly: NonNullable<RecordingSwitch["partly"]>;
}) {
	const named = partly.checkouts ?? [];
	const off = named.filter((each) => !each.on);
	return (
		<>
			<b>
				Nothing kept yet: recording in {partly.on} of {partly.of} checkouts
			</b>
			{named.length > 0 && (
				<span data-testid="pool-checkouts">
					{named.map((each) => (
						<span key={each.name} className="pool-checkout">
							<i
								className={each.on ? "dot" : "dot off"}
								title={each.on ? "recording" : "not recording"}
							/>
							{each.name}
						</span>
					))}
				</span>
			)}
			<span>
				Press <span className="pool-word">record</span> to record in all of them
				{off.length ? ` (${off.map((each) => each.name).join(", ")} too)` : ""}.
				Then each run of your graphs is kept, from your app started through the
				bench or from a graph server.
			</span>
		</>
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
	const grown = useGrowth(props.pool);
	// the graphs that hold cases first, each side in the order served
	const pool = props.pool.toSorted(
		(one, other) => Number(other.kept > 0) - Number(one.kept > 0),
	);
	return (
		<section className="pool" data-component="CasePool" data-testid="case-pool">
			<h2 className="xp-section">
				Cases kept{" "}
				<small>
					by graph · runs kept while recording, from your app or a graph server;
					an experiment chooses from them
				</small>
			</h2>
			{props.pool.some(({ kept }) => kept > 0) ? (
				<DataGrid
					component="CasePoolGrid"
					label="cases kept"
					columns={columns(now, grown)}
					groups={[{ rows: pool }]}
					keyOf={({ graph }) => graph}
					rowOf={({ graph }) => ({ testId: `pool-row-${graph}` })}
				/>
			) : (
				<PoolEmpty recording={recording} now={now} pool={props.pool} />
			)}
		</section>
	);
}
