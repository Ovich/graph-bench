// One node's calls, of a run's: chips while they are few and there is room, a menu otherwise.
import { useState } from "react";

const CHIPS_MAX = 4;

export function NodeFilter(props: {
	/** The node of every call, in order: each counted. */
	nodes: string[];
	node?: string;
	/** The choice that narrows nothing. */
	all?: string;
	label?: string;
	onNode: (node: string | undefined) => void;
}) {
	const [id] = useState(() => `node-filter-${Math.random()}`);
	const counts = [...Map.groupBy(props.nodes, (node) => node).entries()].map(
		([node, held]) => [node, held.length] as const,
	);
	if (counts.length < 2) return null;
	return (
		<span
			className={counts.length <= CHIPS_MAX ? "nodef few" : "nodef"}
			data-testid="cache-node-filter"
			data-component="cache-node-filter"
		>
			<span className="dt-chips">
				{counts.length <= CHIPS_MAX &&
					counts.map(([node, count]) => (
						<button
							type="button"
							key={node}
							className="dt-chip"
							aria-pressed={props.node === node}
							data-node={node}
							onClick={() =>
								props.onNode(props.node === node ? undefined : node)
							}
						>
							{node.split("/").at(-1)} <b>{count}</b>
						</button>
					))}
			</span>
			<select
				id={id}
				aria-label={props.label ?? "one step's calls"}
				value={props.node ?? ""}
				onChange={(event) => props.onNode(event.target.value || undefined)}
			>
				<option value="">{props.all ?? "All steps"}</option>
				{counts.map(([node, count]) => (
					<option key={node} value={node}>
						{node.replaceAll("/", " › ")} ({count})
					</option>
				))}
			</select>
		</span>
	);
}
