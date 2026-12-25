// One step's calls, of all those shown: chips while they are few and there is room, a menu otherwise, by graph where there
// are several.
import { useState } from "react";

const CHIPS_MAX = 4;

export interface StepCalls {
	graphId: string;
	/** The nodes to it, within its graph. */
	path: string[];
	calls: number;
}

export const stepKeyOf = (step: Pick<StepCalls, "graphId" | "path">): string =>
	[step.graphId, ...step.path].join("/");

export function NodeFilter(props: {
	steps: StepCalls[];
	/** The one chosen, by `stepKeyOf`. */
	node?: string;
	onNode: (node: string | undefined) => void;
}) {
	const [id] = useState(() => `node-filter-${Math.random()}`);
	const { steps, node } = props;
	if (steps.length < 2) return null;
	const graphs = Map.groupBy(steps, ({ graphId }) => graphId);
	const isFew = steps.length <= CHIPS_MAX && graphs.size === 1;
	const wordsOf = ({ path }: StepCalls) => path.join(" › ");
	const options = (of: StepCalls[]) =>
		of.map((step) => (
			<option
				key={stepKeyOf(step)}
				value={stepKeyOf(step)}
				title={`${step.graphId} › ${wordsOf(step)}`}
			>
				{wordsOf(step)} ({step.calls.toLocaleString("en-US")})
			</option>
		));
	return (
		<span
			className={isFew ? "nodef few" : "nodef"}
			data-testid="cache-node-filter"
			data-component="cache-node-filter"
		>
			<span className="dt-chips">
				{isFew &&
					steps.map((step) => {
						const key = stepKeyOf(step);
						return (
							<button
								type="button"
								key={key}
								className="dt-chip"
								aria-pressed={node === key}
								data-node={step.path.join("/")}
								title={wordsOf(step)}
								onClick={() => props.onNode(node === key ? undefined : key)}
							>
								{step.path.at(-1)} <b>{step.calls}</b>
							</button>
						);
					})}
			</span>
			<select
				id={id}
				aria-label="one step's calls"
				value={node ?? ""}
				title={node?.replaceAll("/", " › ")}
				onChange={(event) => props.onNode(event.target.value || undefined)}
			>
				<option value="">All steps</option>
				{graphs.size === 1
					? options(steps)
					: [...graphs].map(([graphId, of]) => (
							<optgroup key={graphId} label={graphId}>
								{options(of)}
							</optgroup>
						))}
			</select>
		</span>
	);
}
