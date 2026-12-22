// T123 (V2-20): a stage whose count is all in is done, as the CLI says it ("v1 judged"): never under way, never late.
import { expect, test } from "bun:test";
import type { ExperimentStage } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { StageSteps, StageTrack } from "./stage";

const judged: ExperimentStage = {
	at: 3,
	words: "v1 judged",
	done: 72,
	of: 72,
	unit: "judgments",
	since: "2026-12-22T10:00:00.000Z",
};

test("T123 (V2-20): judging with every judgment in reads done, and says no last progress", () => {
	const steps = renderToStaticMarkup(
		<StageSteps stage={judged} version="v1" />,
	);
	expect(steps).toContain('<div class="done"><b>judging</b><span>done</span>');
	expect(steps).not.toContain('class="now"');
	const track = renderToStaticMarkup(<StageTrack stage={judged} />);
	expect(track).not.toContain('class="now"');
	expect(track).not.toContain("last progress");
	// under way, it is under way
	const under = renderToStaticMarkup(
		<StageSteps
			stage={{ ...judged, done: 70, words: "v1 judging" }}
			version="v1"
		/>,
	);
	expect(under).toContain('<div class="now"><b>judging</b>');
});
