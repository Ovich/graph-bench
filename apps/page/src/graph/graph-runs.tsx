// Beside the drawing: the runs of the graph in the range, oldest first, one of them picked to be drawn alone. And over it:
// the range's graphs in one line, the called ones after those that called them.
import {
	type GraphMark,
	nothingWordsOf,
	type RangeAnswerOf,
	type RangeRun,
} from "@graph-bench/contracts";
import { useEffect, useLayoutEffect, useRef } from "react";
import { countOf } from "../lib/amount-words";
import { localTimeOf, wholeMomentOf } from "../lib/local-time";
import { isPageKey } from "../lib/page-key";
import { Live } from "../lib/pulse";
import {
	dayWordsOf,
	isGoing,
	type RunsPlace,
	runTimeWords,
	standingOf,
} from "../runs";

export interface RunOfGraph {
	graphId: string;
	name: string;
	startedAt: string;
	endedAt?: string;
	/** The outermost run it is, or that called it. */
	holder: RangeRun;
	/** Why nothing of it is drawn. */
	nothing?: string;
}

/** The graph's runs in the range, its own and those another graph's run called. */
export function runsOfGraph(
	{ runs, nothing }: RangeAnswerOf<"graph">,
	graphId: string,
): RunOfGraph[] {
	return runs
		.flatMap((holder): RunOfGraph[] => {
			const code = nothing[holder.address];
			return [
				...(holder.graphId === graphId
					? [
							{
								...holder,
								holder,
								...(code && { nothing: nothingWordsOf("graph", holder, code) }),
							},
						]
					: []),
				...holder.nested
					.filter((each) => each.graphId === graphId)
					.map((each) => ({ ...each, holder })),
			];
		})
		.sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}

/** `24 Dec 14:02:11`, as the time shown over the views is written. */
export const whenWordsOf = (iso: string): string =>
	`${dayWordsOf(new Date(iso), new Date())} ${localTimeOf(iso)}`;

const isAtEnd = (box: HTMLElement) =>
	box.scrollTop + box.clientHeight >= box.scrollHeight - 28;

export function GraphRuns(props: {
	runs: RunOfGraph[];
	picked?: string;
	place: RunsPlace;
	onPick: (name: string | undefined) => void;
}) {
	const { runs, picked, place, onPick } = props;
	const box = useRef<HTMLDivElement>(null);
	const wasAtEnd = useRef(true);
	const isListed = runs.some(({ name }) => name === picked);
	const last = runs.at(-1)?.name;
	// what comes in below stays in view while the end is; the browser holds the place when something comes in above
	// biome-ignore lint/correctness/useExhaustiveDependencies: when the end moves, or the newest is asked for.
	useLayoutEffect(() => {
		if (wasAtEnd.current && !picked && box.current)
			box.current.scrollTop = box.current.scrollHeight;
	}, [last, place.toNewest]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: the one picked is in view, however it was picked.
	useLayoutEffect(() => {
		box.current
			?.querySelector("[aria-pressed=true]")
			?.scrollIntoView({ block: "nearest" });
	}, [picked, isListed]);
	// biome-ignore lint/correctness/useExhaustiveDependencies: once for each part, while the one picked is in none read.
	useEffect(() => {
		if (picked && !isListed) place.readEarlier?.();
	}, [picked, isListed, place.earlier?.before]);
	const latest = useRef(onPick);
	latest.current = onPick;
	useEffect(() => {
		if (!picked) return;
		const onKey = (event: KeyboardEvent) => {
			// a step opened beside the drawing closes first
			if (event.key !== "Escape" || event.defaultPrevented) return;
			if (!isPageKey(event) || document.querySelector(".split.open")) return;
			latest.current(undefined);
		};
		window.addEventListener("keydown", onKey, true);
		return () => window.removeEventListener("keydown", onKey, true);
	}, [picked]);
	const step = (event: React.KeyboardEvent) => {
		const by = { ArrowDown: 1, j: 1, ArrowUp: -1, k: -1 }[event.key];
		if (!by) return;
		event.preventDefault();
		event.stopPropagation();
		const lines = [
			...(box.current?.querySelectorAll<HTMLElement>(".graph-run") ?? []),
		];
		const at = lines.indexOf(document.activeElement as HTMLElement);
		const next = lines[Math.max(0, Math.min(lines.length - 1, at + by))];
		next?.focus();
		// with one picked, the keys go from run to run
		if (picked && next?.dataset.name) onPick(next.dataset.name);
	};
	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: its runs are the buttons in it
		<div
			className="graph-runs"
			ref={box}
			data-component="graph-runs"
			onScroll={({ currentTarget }) => {
				wasAtEnd.current = isAtEnd(currentTarget);
			}}
			onKeyDown={step}
		>
			<div className="graph-runs-head">
				{countOf(runs.length, "run")}
				<button
					type="button"
					disabled={!picked}
					onClick={() => onPick(undefined)}
				>
					all together
				</button>
			</div>
			{place.earlier && (
				<button
					type="button"
					className="graph-runs-earlier"
					onClick={place.readEarlier}
				>
					{place.readsEarlier ? "reading" : "read"}{" "}
					{countOf(place.earlier.runs, "earlier run")}
				</button>
			)}
			{runs.map((run) => (
				<RunLine
					key={run.name}
					run={run}
					showsDay={place.showsDays}
					isPicked={run.name === picked}
					onPress={() => onPick(run.name === picked ? undefined : run.name)}
				/>
			))}
		</div>
	);
}

function RunLine(props: {
	run: RunOfGraph;
	showsDay: boolean;
	isPicked: boolean;
	onPress: () => void;
}) {
	const { run, isPicked } = props;
	const isOwn =
		run.holder.name === run.name && run.holder.graphId === run.graphId;
	const { words, tone } = standingOf(run.holder.status);
	const isLive = isGoing(run.holder) && !run.endedAt;
	return (
		<button
			type="button"
			className={run.nothing ? "graph-run still" : "graph-run"}
			aria-pressed={isPicked}
			title={[
				`${run.graphId}/${run.name}, ${wholeMomentOf(run.startedAt)}`,
				isOwn ? words : `called by ${run.holder.address}`,
				run.nothing,
			]
				.filter(Boolean)
				.join("\n")}
			data-testid="graph-run"
			data-name={run.name}
			onClick={props.onPress}
		>
			<time
				className={props.showsDay ? "with-day" : undefined}
				dateTime={run.startedAt}
			>
				{(props.showsDay ? whenWordsOf : localTimeOf)(run.startedAt)}
			</time>
			<code>{run.name}</code>
			<span className="r">
				{isLive ? (
					<Live title="running now" />
				) : isOwn && tone ? (
					<span className={`stands-${tone}`}>
						{tone === "wait" ? "waiting" : words}
					</span>
				) : (
					runTimeWords({ ...run, status: "success" }, 0)
				)}
			</span>
		</button>
	);
}

export interface GraphInLine {
	graphId: string;
	runs: number;
	calledOnly: boolean;
	mark?: { kind: GraphMark; words: string };
}

export function GraphLine(props: {
	graphs: GraphInLine[];
	shown?: string;
	onGraph: (graphId: string) => void;
}) {
	const line = useRef<HTMLElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: another graph shown is in view in the line.
	useEffect(() => {
		line.current
			?.querySelector("[aria-pressed=true]")
			?.scrollIntoView({ block: "nearest", inline: "nearest" });
	}, [props.shown]);
	const called = props.graphs.findIndex(({ calledOnly }) => calledOnly);
	return (
		<nav
			className="graph-line"
			ref={line}
			aria-label="the graphs that ran; g to go to another"
			data-component="graph-line"
		>
			{props.graphs.map(({ graphId, runs, mark }, at) => (
				<span key={graphId}>
					{at === called && at > 0 && <small>called</small>}
					<button
						type="button"
						aria-pressed={graphId === props.shown}
						data-testid={`graph-line-${graphId}`}
						onClick={() => props.onGraph(graphId)}
					>
						{graphId} <small>{runs.toLocaleString("en-US")}</small>
						{mark && <i className={`gmark ${mark.kind}`} title={mark.words} />}
					</button>
				</span>
			))}
		</nav>
	);
}
