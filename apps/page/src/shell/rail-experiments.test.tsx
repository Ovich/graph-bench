// The rail's Experiments entry: its count, and New experiment lit only on the open draft's wizard (GP1 GUI-14).
import { expect, test } from "bun:test";
import type { InstanceState } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { isNewExperimentAddress } from "./experiments-pane";
import { Rail } from "./rail";

const railWith = (experiments?: InstanceState["experiments"]) =>
	renderToStaticMarkup(
		<Rail
			state={
				{
					servers: [],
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
			onLabs={false}
			onExperiments={() => {}}
			onWizardShown={false}
			onNewExperiment={() => {}}
			onCallLabsShown={false}
			onCallLabs={() => {}}
			marks={{}}
			onShow={() => {}}
			onGraphs={() => {}}
			beat={0}
		/>,
	);

test("the Experiments entry carries how many experiments there are, and no count while there is none", () => {
	expect(railWith({ count: 3, draft: 3 })).toMatch(
		/data-testid="experiments-count" title="3 experiments">3</,
	);
	expect(railWith()).not.toContain("experiments-count");
});

test("New experiment is lit on the open draft's wizard, never on a started experiment's setup", () => {
	expect(isNewExperimentAddress("wizard:", undefined)).toBe(true);
	expect(isNewExperimentAddress("exp:2/wizard", 2)).toBe(true);
	expect(isNewExperimentAddress("exp:1/wizard", 2)).toBe(false);
	expect(isNewExperimentAddress("exp:1/wizard", undefined)).toBe(false);
	expect(isNewExperimentAddress("exp:1/compare:1", 1)).toBe(false);
	expect(isNewExperimentAddress(undefined, 1)).toBe(false);
});
