// The marks at a drawn node's corners: how many of its calls failed (top right), and the live pulse while it runs (top
// left, 0.3.0: two motions only).
import type { CallRow } from "@graph-bench/contracts";
import { Live } from "../lib/pulse";
import type { GraphLayout } from "./graph-layout";

/** How many of a node's model calls failed, at its corner, whether or not the node went on. */
export function FailedMark(props: {
	node: GraphLayout["nodes"][number];
	calls: CallRow[];
}) {
	const { node, calls } = props;
	if (calls.length === 0) return null;
	return (
		<g className="failmark" data-testid={`node-failed-${node.id}`}>
			<title>
				{calls
					.map((call) => `call ${call.number} failed: ${call.error}`)
					.join("\n")}
			</title>
			<rect
				x={node.x + node.width - 54}
				y={node.y - 8}
				width={48}
				height={16}
				rx={8}
			/>
			<text x={node.x + node.width - 30} y={node.y + 4} textAnchor="middle">
				{calls.length} failed
			</text>
		</g>
	);
}

/** A node executing now: the one live pulse at its top-left corner (0.3.0, two motions only). */
export function RunningMark(props: { node: GraphLayout["nodes"][number] }) {
	return (
		<foreignObject
			className="node-live"
			x={props.node.x + 4}
			y={props.node.y + 4}
			width={10}
			height={10}
		>
			<Live title="running now" />
		</foreignObject>
	);
}
