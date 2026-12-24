// Setup shown on the page (prototype setup-progress): an experiment drafted, its next step on its line and all of them on
// its own page, until it starts; nothing of cases or of a price (runs-cases-waves#D1).
import { expect, test } from "bun:test";
import type {
	ExperimentSetup,
	ExperimentsOverview,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { DraftPage } from "./draft-page";
import { experiment, setupAt } from "./experiment.fixture";
import { Experiments } from "./experiments-screen";
import { SetupSteps } from "./setup-steps";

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
		"State Experiment Outcome Size Last draft intake should place every result the CV states, nothing invented next: write its questions 2 questions 17 min",
	);
	expect(html).toContain(
		'data-component="ExperimentLine" data-testid="setup-line"',
	);
	// the experiments alone on the page: no table of recorded cases under them
	expect(html.match(/<section class="dg"/g)).toHaveLength(1);
	// its steps are on its own page
	expect(html).not.toContain("SetupSteps");
	const noGoal = shown({ setups: [setupAt(1, { goal: undefined })] });
	expect(textOf(noGoal)).toContain(
		"experiments/intake.yaml · goal not written next: write its questions",
	);
});

test("written, then a budget given: the next step on the line, the questions alone its size", () => {
	expect(textOf(shown({ setups: [setupAt(2)] }))).toContain(
		"next: the person's yes to a budget 2 questions",
	);
	expect(textOf(shown({ setups: [setupAt(3)] }))).toContain(
		"ready 2 questions",
	);
	expect(opened(setupAt(2))).toContain(
		"✓ questions 2 of 2 written · 1 better, 1 must not worsen ● budget your yes to a budget, given through your agent",
	);
	expect(opened(setupAt(3))).toContain("✓ budget $5.00 for this project");
});

const opened = (setup: ExperimentSetup) =>
	textOf(
		renderToStaticMarkup(
			<DraftPage setup={setup} onList={() => {}} now={NOW} />,
		),
	);

test("a draft opened: the way back, its goal, then its steps, the line that starts it once ready", () => {
	const goal =
		"intake should place every result the CV states, nothing invented";
	expect(opened(setupAt(3))).toStartWith(
		`Experiments › ${goal} ${goal} intake draft ✓ drafted`,
	);
	expect(opened(setupAt(3))).toContain(
		"then your agent starts it: gbench start experiments/intake.yaml",
	);
	expect(opened(setupAt(2))).not.toContain("gbench start");
	expect(opened(setupAt(1, { goal: undefined }))).toStartWith(
		"Experiments › experiments/intake.yaml experiments/intake.yaml · goal not written",
	);
});

test("opened once drafted: each step in the CLI's words", () => {
	const text = textOf(
		renderToStaticMarkup(<SetupSteps setup={setupAt(1)} now={NOW} />),
	);
	expect(text).toBe(
		"✓ drafted experiments/intake.yaml · intake · propose · 17 min " +
			"● questions 0 of 2 written: better and must not worsen still hold their placeholders " +
			"○ budget your yes to a budget, given through your agent " +
			"then your agent starts it",
	);
});

test("started: an experiment's own line, opened on a press, the setup gone", () => {
	const html = shown({ experiments: [experiment] });
	expect(html).toContain('data-testid="experiment-line-1"');
	expect(html).not.toContain("setup-line");
});

test("V5-m4: a draft from an ended experiment's file says it is a new experiment from it, with its start line", () => {
	expect(opened(setupAt(3, { after: 3 }))).toContain(
		"a new experiment from experiments/intake.yaml (exp:3 ended)",
	);
	// one never started from another's file says nothing of it
	expect(opened(setupAt(3))).not.toContain("a new experiment from");
});
