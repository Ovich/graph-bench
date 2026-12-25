// Under a drawn step's name: in one run, how often it ran and how long it was at work; over a range, in how many of the
// graph's runs something of it was recorded, and what its calls come to.
import type { RangeGraphNode } from "@graph-bench/contracts";
import type { NodeCalls } from "../calls";
import { countOf, dollarsOf } from "../lib/amount-words";
import { clockWords } from "../lib/clock";
import type { GraphLayout } from "./graph-layout";
import type { NodeBusy } from "./node-busy";

type PlacedNode = GraphLayout["nodes"][number];

/** How often it ran and how long; along its foot, that time as a part of the run's. */
export function NodeSecondLine(props: {
	node: PlacedNode;
	calls?: NodeCalls;
	busy?: NodeBusy;
}) {
	const { node, calls, busy } = props;
	if (!calls && !busy) return null;
	const words = [
		busy && busy.tasks > 1 && `×${busy.tasks}`,
		busy && busy.busyMs !== null && clockWords(busy.busyMs),
		!busy && calls && countOf(calls.calls, "call"),
	]
		.filter(Boolean)
		.join("  ");
	const room = node.width - 2;
	return (
		<>
			<title>
				{[
					busy &&
						`${countOf(busy.tasks, "task")}, ${busy.busyMs === null ? "their time not recorded" : `at work ${clockWords(busy.busyMs)} of the run's ${clockWords(busy.runMs)}`}`,
					calls &&
						`${countOf(calls.calls, "call")}, ${calls.tokens.toLocaleString("en-US")} tokens`,
				]
					.filter(Boolean)
					.join("\n")}
			</title>
			<text
				className="node-calls"
				data-testid={`node-calls-${node.id}`}
				x={node.x + node.width / 2}
				y={node.y + node.height / 2 + 13}
				textAnchor="middle"
			>
				{words}
			</text>
			{busy && busy.busyMs !== null && (
				<rect
					className="node-busy"
					x={node.x + 1}
					y={node.y + node.height - 4}
					width={Math.max(2, room * Math.min(1, busy.busyMs / busy.runMs))}
					height={3}
					rx={1}
				/>
			)}
		</>
	);
}

export const runsOfWords = (runs: number, of: number): string =>
	`${runs.toLocaleString("en-US")} of ${of.toLocaleString("en-US")}`;

const figuresOf = (sum: RangeGraphNode): string =>
	[
		sum.calls > 0 && countOf(sum.calls, "call"),
		sum.ms !== null && clockWords(sum.ms),
		sum.cost !== null && dollarsOf(sum.cost),
	]
		.filter(Boolean)
		.join(" · ");

/** How many lines a step has under its name, over a range. */
export const sumLinesOf = (sum: RangeGraphNode | undefined): 0 | 1 | 2 =>
	sum ? (figuresOf(sum) ? 2 : 1) : 0;

/** `136 of 291 runs`, then its calls, its time and its cost, all of them together. */
export function NodeSumLines(props: {
	node: PlacedNode;
	sum: RangeGraphNode;
	/** The graph's runs in the range. */
	of: number;
}) {
	const { node, sum } = props;
	const figures = figuresOf(sum);
	const line = (words: string, down: number) => (
		<text
			className="node-calls"
			x={node.x + node.width / 2}
			y={node.y + node.height / 2 + down}
			textAnchor="middle"
		>
			{words}
		</text>
	);
	return (
		<g data-testid={`node-sum-${node.id}`}>
			<title>
				{`recorded in ${runsOfWords(sum.runs, props.of)} runs${figures && `; together ${figures}`}`}
			</title>
			{line(`${runsOfWords(sum.runs, props.of)} runs`, figures ? 5 : 13)}
			{figures && line(figures, 20)}
		</g>
	);
}
