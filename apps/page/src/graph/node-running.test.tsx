// A node executing is live: the one live pulse at its corner, its outline still (0.3.0, two motions only).
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { GraphPictureSvg } from "./graph-tool";

const shown = (state: string) =>
	renderToStaticMarkup(
		<GraphPictureSvg
			nodeCalls={new Map()}
			busy={new Map()}
			layout={
				{
					nodes: [
						{
							id: "think",
							label: "think",
							x: 0,
							y: 0,
							width: 120,
							height: 40,
							isTerminal: false,
							isSubgraph: false,
						},
					],
					edges: [],
					width: 120,
					height: 40,
				} as never
			}
			states={new Map([["think", state]])}
			zoom={1}
			highlighted={null}
			failedCalls={[]}
			onPick={() => {}}
			filter=""
		/>,
	);

test("a running node carries the live pulse; a node that ran none", () => {
	expect(shown("running")).toContain('class="pulse live"');
	expect(shown("ran")).not.toContain('class="pulse');
});
