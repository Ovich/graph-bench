// L-6: a call the run's nested run made names that run, in its row and, opened, with the way to it.
import { expect, test } from "bun:test";
import { callRow, rangeRun } from "../runs/range.fixture";
import { callsDrawn } from "./calls-tool.fixture";

const application = rangeRun(1, { graphId: "application", name: "r249" });

const htmlOf = (call?: string) =>
	callsDrawn(
		[application],
		(run) => [
			callRow(run, 1),
			callRow(run, 2, {
				node: "gatherer › answer_placed",
				path: ["gatherer › answer_placed"],
				nestedRun: "profile_reading/r179",
			}),
		],
		{ place: { at: { graphId: "application", run: "r249", call } } },
	);

test("L-6: the row of a call the nested run made says the run, its path led by that run's graph; the run's own call says none", () => {
	// the list alone: the steps to choose from name the graph too
	const html = htmlOf().replace(/<button.*?<\/button>/gs, "");
	expect(html.match(/>in profile_reading\/r179</g)?.length).toBe(1);
	expect(html.match(/title="profile_reading › gatherer/g)?.length).toBe(1);
});

test("L-6: the opened call the nested run made leads to that run", () => {
	expect(htmlOf("0002")).toContain('data-testid="call-nested-run"');
	expect(htmlOf("0001")).not.toContain('data-testid="call-nested-run"');
});
