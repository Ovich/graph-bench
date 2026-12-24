// An experiment drafted, the project's first: the screen the first one has, its goal there (runs-cases-waves#D36). Beside others, on
// its line in the list until it starts: its goal, its next step; it has no page of its own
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

test("the first one drafted: the opening screen stays, its goal in its place, the line and the original's row say what is next; no list", () => {
	const html = shown({ setups: [setupAt(1)] });
	expect(html).toContain('data-testid="overview-empty"');
	expect(html).toContain('data-testid="now-line"');
	expect(html).not.toContain("setup-line");
	expect(html).toContain(
		"<h1>intake should place every result the CV states, nothing invented</h1>",
	);
	expect(textOf(html)).toContain(
		"Experiment drafted Your agent opens it next. ",
	);
	expect(textOf(html)).toContain("drafted, not opened yet");
	const noGoal = shown({ setups: [setupAt(1, { goal: undefined })] });
	expect(textOf(noGoal)).toContain(
		"Your turn Tell your agent what should get better in your app.",
	);
});

test("drafted: a line of its own, its goal or its file, the next step, its size", () => {
	const html = shown({ experiments: [experiment], setups: [setupAt(1)] });
	expect(textOf(html)).toContain(
		"State Experiment Outcome Size Last draft intake should place every result the CV states, nothing invented next: write its rubric 2 criteria 17 min",
	);
	// nothing to open: its line says it all
	expect(html).toMatch(
		/<div class="dg-row"[^>]*data-component="ExperimentLine" data-testid="setup-line"/,
	);
	// the experiments alone on the page: no table of recorded cases under them
	expect(html.match(/<section class="dg"/g)).toHaveLength(1);
	const noGoal = shown({
		experiments: [experiment],
		setups: [setupAt(1, { goal: undefined })],
	});
	expect(textOf(noGoal)).toContain(
		"experiments/intake.yaml · goal not written next: write its rubric",
	);
});

test("written, then a budget given: the next step on the line, the questions alone its size", () => {
	const lineAt = (done: 2 | 3) =>
		textOf(shown({ experiments: [experiment], setups: [setupAt(done)] }));
	expect(lineAt(2)).toContain("next: the person's yes to a budget 2 criteria");
	expect(lineAt(3)).toContain("ready 2 criteria");
});

test("started: an experiment's own line, opened on a press, the setup gone", () => {
	const html = shown({ experiments: [experiment] });
	expect(html).toContain('data-testid="experiment-line-1"');
	expect(html).not.toContain("setup-line");
});
