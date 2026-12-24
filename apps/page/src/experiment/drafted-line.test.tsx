// An experiment drafted, on its line in the list until it starts: its goal, its next step; it has no page of its own
// (runs-cases-waves#D24), nothing of cases or of a price (runs-cases-waves#D1).
import { expect, test } from "bun:test";
import type { ExperimentsOverview } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { experiment, setupAt } from "./experiment.fixture";
import { Experiments } from "./experiments-screen";

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.replaceAll("&#x27;", "'")
		.replaceAll("&quot;", '"')
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.trim();
const NOW = Date.parse("2026-12-18T11:00:00.000Z");
const shown = (overview: Partial<ExperimentsOverview>) =>
	renderToStaticMarkup(
		<Experiments
			overview={{ experiments: [], ...overview }}
			onLab={() => {}}
			now={NOW}
		/>,
	);

test("drafted: a line of its own, its goal or its file, the next step, its size", () => {
	const html = shown({ setups: [setupAt(1)] });
	expect(textOf(html)).toContain(
		"State Experiment Outcome Size Last draft intake should place every result the CV states, nothing invented next: write its rubric 2 questions 17 min",
	);
	// nothing to open: its line says it all
	expect(html).toMatch(
		/<div class="dg-row"[^>]*data-component="ExperimentLine" data-testid="setup-line"/,
	);
	// the experiments alone on the page: no table of recorded cases under them
	expect(html.match(/<section class="dg"/g)).toHaveLength(1);
	const noGoal = shown({ setups: [setupAt(1, { goal: undefined })] });
	expect(textOf(noGoal)).toContain(
		"experiments/intake.yaml · goal not written next: write its rubric",
	);
});

test("written, then a budget given: the next step on the line, the questions alone its size", () => {
	expect(textOf(shown({ setups: [setupAt(2)] }))).toContain(
		"next: the person's yes to a budget 2 questions",
	);
	expect(textOf(shown({ setups: [setupAt(3)] }))).toContain(
		"ready 2 questions",
	);
});

test("started: an experiment's own line, opened on a press, the setup gone", () => {
	const html = shown({ experiments: [experiment] });
	expect(html).toContain('data-testid="experiment-line-1"');
	expect(html).not.toContain("setup-line");
});
