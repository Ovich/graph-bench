// The rail's Experiments entry: its count.
import { expect, test } from "bun:test";
import type { InstanceState } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { Rail } from "./rail";

const railWith = (experiments?: InstanceState["experiments"]) =>
	renderToStaticMarkup(
		<Rail
			state={
				{
					servers: [],
					notAttached: [],
					instance: {},
					project: { folder: "demo" },
					...(experiments ? { experiments } : {}),
				} as never
			}
			disconnected={false}
			theme="light"
			onToggleTheme={() => {}}
			folded={false}
			onFold={() => {}}
			onNowShown={false}
			onNow={() => {}}
			onLabs={false}
			onExperiments={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			marks={{}}
			markCauses={{}}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);

test("the Experiments entry carries how many experiments there are, and no count while there is none", () => {
	expect(railWith({ count: 3 })).toMatch(
		/data-testid="experiments-count" title="3 experiments">3</,
	);
	expect(railWith()).not.toContain("experiments-count");
});
