// Which graphs' runs are shown: each graph that ran in the time shown, with its runs, its state and its mark, to tick or
// to keep alone. It narrows what is listed and moves nothing.
import type {
	ActivityMark,
	InstanceState,
	RangeGraph,
} from "@graph-bench/contracts";
import { useEffect, useRef } from "react";
import { countOf } from "../lib/amount-words";
import { useDismiss } from "../lib/dismiss";
import { UnderscoreBreaks } from "../lib/underscore-breaks";
import {
	graphMarkOf,
	graphMarkWordsOf,
	notServedGraphsOf,
} from "./graph-mark-words";
import { graphFactsOf, graphsShown } from "./graphs-once";
import { SERVING_WORD } from "./sources-line";

export function GraphsFilter(props: {
	/** Those that ran in the time shown; none while it is read. */
	ran?: RangeGraph[];
	/** The bench's, for each graph's own. */
	state: InstanceState | null;
	marks: Record<string, ActivityMark>;
	/** Those kept; none, every graph. */
	kept: string[];
	onKept: (graphIds: string[]) => void;
	isOpen: boolean;
	onOpen: (isOpen: boolean) => void;
}) {
	const { ran, kept, isOpen, onOpen } = props;
	const root = useRef<HTMLDivElement>(null);
	const first = useRef<HTMLButtonElement>(null);
	useDismiss(isOpen, root, () => onOpen(false));
	useEffect(() => {
		if (isOpen) first.current?.focus();
	}, [isOpen]);
	// after those that ran, the others: one of them kept is why nothing is listed
	const others = [
		...new Set([
			...kept,
			...graphsShown(props.state).map(({ graph_id }) => graph_id),
		]),
	].filter((id) => !ran?.some(({ graphId }) => graphId === id));
	const listed: RangeGraph[] = [
		...(ran ?? []),
		...(ran ? others : kept).map((graphId) => ({
			graphId,
			runs: 0,
			nested: 0,
		})),
	];
	const toggle = (graphId: string) =>
		props.onKept(
			kept.includes(graphId)
				? kept.filter((id) => id !== graphId)
				: [...kept, graphId],
		);
	return (
		<div className="pick" ref={root} data-component="graphs-filter">
			<button
				type="button"
				className="pick-b"
				aria-haspopup="dialog"
				aria-expanded={isOpen}
				title={
					kept.length
						? `only the runs of ${kept.join(", ")}, or that called one`
						: "the runs of every graph; press to keep some"
				}
				data-testid="graphs-filter"
				onClick={() => onOpen(!isOpen)}
			>
				<b className={kept.length ? undefined : "all"}>
					{kept.length === 0
						? "All graphs"
						: kept.length === 1
							? kept[0]
							: countOf(kept.length, "graph")}
				</b>{" "}
				<span aria-hidden="true">▾</span>
			</button>
			{isOpen && (
				<div
					className="pick-menu graphs-menu"
					role="dialog"
					aria-label="the graphs shown"
					data-testid="graphs-filter-menu"
				>
					<button
						type="button"
						ref={first}
						className={kept.length ? "pick-row" : "pick-row on"}
						aria-pressed={kept.length === 0}
						data-testid="graphs-all"
						onClick={() => props.onKept([])}
					>
						All graphs
					</button>
					{listed.map((each) => (
						<GraphLine
							key={each.graphId}
							ran={each}
							state={props.state}
							marks={props.marks}
							isKept={kept.includes(each.graphId)}
							onToggle={() => toggle(each.graphId)}
							onOnly={() => props.onKept([each.graphId])}
						/>
					))}
					{listed.length === 0 && (
						<div className="graphs-none">
							{ran ? "No graph ran in this time." : "reading the graphs…"}
						</div>
					)}
				</div>
			)}
		</div>
	);
}

export function GraphLine(props: {
	ran: RangeGraph;
	state: InstanceState | null;
	marks: Record<string, ActivityMark>;
	isKept: boolean;
	onToggle: () => void;
	onOnly: () => void;
}) {
	const { ran } = props;
	const graph = graphsShown(props.state).find(
		({ graph_id }) => graph_id === ran.graphId,
	);
	const mark = graph && graphMarkOf(graph, props.marks);
	const state =
		graph?.state && graph.state !== "up"
			? SERVING_WORD[graph.state]
			: undefined;
	return (
		<div
			className={ran.runs ? "graphs-line" : "graphs-line still"}
			data-testid={`filter-graph-${ran.graphId}`}
			title={graph && graphFactsOf(graph, props.state?.servers)}
		>
			<label>
				<input
					type="checkbox"
					checked={props.isKept}
					onChange={props.onToggle}
				/>
				<span className={mark ? `gmark ${mark}` : "gmark"} />
				<span className="graphs-name">
					<UnderscoreBreaks name={ran.graphId} />
				</span>
				<span className="graphs-says">
					{[
						mark &&
							graph &&
							graphMarkWordsOf(mark, graph, notServedGraphsOf(props.state)),
						state,
					]
						.filter(Boolean)
						.join(" · ")}
				</span>
				<span
					className="graphs-runs"
					title={
						ran.nested
							? `in ${ran.nested} of them another graph called it`
							: undefined
					}
				>
					{ran.runs ? countOf(ran.runs, "run") : "none in this time"}
				</span>
			</label>
			<button
				type="button"
				title={`${ran.graphId} alone`}
				data-testid={`only-${ran.graphId}`}
				onClick={props.onOnly}
			>
				only
			</button>
		</div>
	);
}
