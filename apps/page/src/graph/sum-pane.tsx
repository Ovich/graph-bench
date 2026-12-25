// A step opened with no run picked: what the range's runs come to in it, and the way to each in its own view.
import type { RangeGraphNode, RangeGraphSum } from "@graph-bench/contracts";
import { countOf, dollarsOf } from "../lib/amount-words";
import { clockWords } from "../lib/clock";
import { runsOfWords } from "./node-lines";

/** The views a step's part of the range is read in. */
export type StepView = "calls" | "state" | "store" | "cost";

/** `2:51, 3 runs without a time`: how much of it the sum is short of. */
export const togetherWordsOf = ({
	ms,
	untimed,
}: Pick<RangeGraphNode, "ms" | "untimed">): string =>
	ms === null
		? "not recorded"
		: [
				clockWords(ms),
				untimed > 0 && `${countOf(untimed, "run")} without a time`,
			]
				.filter(Boolean)
				.join(", ");

export function SumPane(props: {
	sum: RangeGraphSum;
	node?: RangeGraphNode;
	onOpenIn: (view: StepView, node: string) => void;
}) {
	const { sum, node } = props;
	if (!node)
		return (
			<p className="nodenone">
				{sum.withTasks === sum.runs
					? "It did not run in any of these runs."
					: "Not recorded in these runs. A step that calls no model and touches no store leaves no trace in a run whose steps were not kept."}
			</p>
		);
	const line = (
		words: string,
		value: string,
		open?: { view: StepView; label: string },
	) => (
		<div>
			<dt>{words}</dt>
			<dd>
				{value}
				{open && (
					<button
						type="button"
						className="linked"
						data-testid={`step-in-${open.view}`}
						onClick={() => props.onOpenIn(open.view, node.node)}
					>
						{open.label}
					</button>
				)}
			</dd>
		</div>
	);
	const count = (n: number) => n.toLocaleString("en-US");
	// some of its runs may not have been kept whole: with none seen, none is known, not that there was none
	const seen = (n: number) => (n === 0 ? "none recorded" : count(n));
	return (
		<dl className="node-sum" data-testid="node-sum">
			{line("recorded in", `${runsOfWords(node.runs, sum.runs)} runs`)}
			{node.failed > 0 && line("failed in", `${count(node.failed)} runs`)}
			{line(
				"model calls",
				seen(node.calls),
				node.calls > 0 ? { view: "calls", label: "in Calls" } : undefined,
			)}
			{(node.ms !== null || node.untimed > 0) &&
				line("time together", togetherWordsOf(node))}
			{node.cost !== null &&
				line("cost together", dollarsOf(node.cost), {
					view: "cost",
					label: "in Cost",
				})}
			{line(
				"state writes",
				seen(node.writes),
				node.writes > 0 ? { view: "state", label: "in State" } : undefined,
			)}
			{line(
				"store operations",
				seen(node.storeOps),
				node.storeOps > 0 ? { view: "store", label: "in Store" } : undefined,
			)}
		</dl>
	);
}
