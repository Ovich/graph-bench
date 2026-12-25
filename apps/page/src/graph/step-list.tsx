// The steps something was recorded of, in lines, where the graph's definition was not kept to draw them on.
import type { RangeGraphSum } from "@graph-bench/contracts";
import type { NodeCalls } from "../calls";
import { countOf, dollarsOf } from "../lib/amount-words";
import { clockWords } from "../lib/clock";
import { NameCell } from "../lib/name-cell";
import { ToolRow } from "../lib/tool-page";
import { runsOfWords } from "./node-lines";

export function StepList(props: {
	nodes: string[];
	/** With no run picked: the range's figures of each. */
	sum?: RangeGraphSum;
	calls: ReadonlyMap<string, NodeCalls>;
	opened?: string;
	onOpen: (node: string | undefined) => void;
}) {
	const { sum } = props;
	return (
		<div data-component="step-list">
			{props.nodes.map((id) => {
				const held = sum?.nodes.find(({ node }) => node === id);
				const own = props.calls.get(id);
				const calls = held ? held.calls : (own?.calls ?? 0);
				const callsMs = held ? undefined : own?.ms;
				const isOpen = id === props.opened;
				return (
					<ToolRow
						key={id}
						className={isOpen ? "dt-row open" : "dt-row"}
						value={held ?? id}
						expanded={isOpen}
						testId="step-line"
						onOpen={() => props.onOpen(isOpen ? undefined : id)}
					>
						<NameCell path={id.split(":")} />
						<span>
							{held && sum && `${runsOfWords(held.runs, sum.runs)} runs`}
						</span>
						<span
							className="r"
							title={
								callsMs
									? "what its model calls took, added up: the step's own time was not recorded"
									: undefined
							}
						>
							{calls > 0 && countOf(calls, "call")}
							{!!callsMs && `, ${clockWords(callsMs)}`}
						</span>
						<span className="r">{held?.ms != null && clockWords(held.ms)}</span>
						<span className="r">
							{held?.cost != null && dollarsOf(held.cost)}
						</span>
					</ToolRow>
				);
			})}
		</div>
	);
}
