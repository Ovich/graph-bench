// Setup shown on the page (prototype setup-progress): the cases kept by graph filling from the first kept run, then an
// experiment `start --dry-run` drafted, its next step on its line and all of them on its own page, until it starts.
import { expect, test } from "bun:test";
import type {
	ExperimentSetup,
	ExperimentsOverview,
	PoolGraph,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CasePool } from "./case-pool";
import { DraftPage } from "./draft-page";
import { experiment, poolAt, setupAt } from "./experiment.fixture";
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

test("no pool in the records: the screen as before it, no section of cases kept", () => {
	expect(textOf(shown({}))).toBe(
		"No experiments yet Tell your agent what you want to see get better.",
	);
	expect(shown({ experiments: [experiment] })).not.toContain("CasePool");
});

test("none kept: recording off, then on, each says what to do next", () => {
	const off = renderToStaticMarkup(<CasePool pool={poolAt(0)} now={NOW} />);
	expect(textOf(off)).toContain("Nothing kept yet: recording is off");
	expect(textOf(off)).toContain("Press record , or ask your agent.");
	const on = renderToStaticMarkup(
		<CasePool
			pool={poolAt(0)}
			now={NOW}
			recording={{ on: true, since: "2026-12-18T10:16:00.000Z" }}
		/>,
	);
	expect(textOf(on)).toContain("Recording for 44 min · no run kept yet");
	expect(textOf(on)).toContain(
		"Use your app, started through the bench by your agent, or run a graph on its server",
	);
	expect(on).not.toContain("CasePoolGrid");
	expect(textOf(shown({ pool: poolAt(0) }))).toStartWith(
		"Experiments No experiments yet Tell your agent what you want to see get better. An experiment chooses",
	);
});

test("T51: runs there, none a case: how many and why, never no run kept yet", () => {
	const [row] = poolAt(0);
	const on = renderToStaticMarkup(
		<CasePool
			pool={[
				{
					...(row as NonNullable<typeof row>),
					unkept: { runs: 20, why: "store capture idle: no hook.json in /a" },
				},
			]}
			now={NOW}
			recording={{ on: true, since: "2026-12-18T10:16:00.000Z" }}
		/>,
	);
	expect(textOf(on)).toContain(
		"Recording for 44 min · intake: 20 runs, none kept as a case (store capture idle: no hook.json in /a)",
	);
	expect(textOf(on)).not.toContain("no run kept yet");
});

test("filling: the draft offered from the graph that holds the most, the graphs with their counts under it", () => {
	const three = textOf(shown({ pool: poolAt(3) }));
	expect(three).toContain(
		"Tell your agent what you want to see get better. It drafts one from the 3 cases kept of intake. Cases kept",
	);
	expect(three).toEndWith(
		"intake 3 2 min application 2 31 min profile_reading 2 31 min",
	);
});

test("drafted: a line of its own, its goal or its file, the next step, its size", () => {
	const html = shown({ pool: poolAt(14), setups: [setupAt(1)] });
	expect(textOf(html)).toContain(
		"State Experiment Outcome Size Last draft intake should place every result the CV states, nothing invented next: write its questions 2 questions 17 min",
	);
	expect(html).toContain(
		'data-component="ExperimentLine" data-testid="setup-line"',
	);
	// its steps are on its own page
	expect(html).not.toContain("SetupSteps");
	const noGoal = shown({ setups: [setupAt(1, { goal: undefined })] });
	expect(textOf(noGoal)).toContain(
		"experiments/intake.yaml · goal not written next: write its questions",
	);
});

test("checked and budget given: the next step on the line, the cases it chose", () => {
	expect(textOf(shown({ setups: [setupAt(3)] }))).toContain(
		"next: the person's yes to a budget 13 cases · 2 questions 2 min",
	);
	expect(textOf(shown({ setups: [setupAt(4)] }))).toContain("ready 13 cases");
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
	expect(opened(setupAt(4))).toStartWith(
		`Experiments › ${goal} ${goal} intake draft ✓ drafted`,
	);
	expect(opened(setupAt(4))).toContain(
		"then your agent starts it: gbench start experiments/intake.yaml",
	);
	expect(opened(setupAt(3))).not.toContain("gbench start");
	expect(opened(setupAt(1, { goal: undefined }))).toStartWith(
		"Experiments › experiments/intake.yaml experiments/intake.yaml · goal not written",
	);
});

test("opened once drafted: each step in the CLI's words, the mix to come", () => {
	const text = textOf(
		renderToStaticMarkup(<SetupSteps setup={setupAt(1)} now={NOW} />),
	);
	expect(text).toBe(
		"✓ drafted experiments/intake.yaml , drafted from 14 cases kept of intake · may pay for claude-haiku-5-5 · 17 min " +
			"● questions 0 of 2 written: better and must not worsen still hold their placeholders " +
			"○ checked your agent checks it once the questions are written " +
			"○ budget once checked, what it costs: your yes to a budget, given through your agent " +
			"then your agent starts it The mix of cases shows once it is checked.",
	);
});

test("opened once checked: every short value named, on the step and in the mix, with its fix", () => {
	const html = renderToStaticMarkup(
		<SetupSteps setup={setupAt(3)} now={NOW} />,
	);
	const text = textOf(html);
	expect(text).toContain(
		'✓ checked 13 chosen of 14 · short: stage:empty 5 of 8, stage:full 0 of 8 · 1 stale, not replayed · 1 read outside the seed, in ["preferences"]',
	);
	expect(text).toContain(
		"● budget needs about $0.40: your yes to a budget, given through your agent",
	);
	expect(text).toContain(
		"balance: stage · 8 wanted of each value stage:empty 5 of 8 · 5 kept stage:partial 8 of 8 · 9 kept stage:full 0 of 8 · 0 kept",
	);
	expect(text).toContain(
		"stage:empty 3 more · stage:full 8 more keep using your app with recording on, or ask your agent to seed a state and run intake on it",
	);
	// bars scaled to the wanted count
	expect(html).toContain('style="width:62.5%"');
	expect(html).toContain('style="width:100%"');
	expect(
		textOf(renderToStaticMarkup(<SetupSteps setup={setupAt(4)} now={NOW} />)),
	).toContain("✓ budget $5.00 for this project");
});

test("started: an experiment's own line, opened on a press, the setup gone", () => {
	const html = shown({ pool: poolAt(14), experiments: [experiment] });
	expect(html).toContain('data-testid="experiment-line-1"');
	expect(html).not.toContain("setup-line");
});

test("V2-17: stale cases are never offered for a draft: said stale, with how to keep fresh ones", () => {
	const allStale = poolAt(3).map((graph) => ({ ...graph, stale: graph.kept }));
	const said = textOf(shown({ pool: allStale }));
	expect(said).not.toContain("It drafts one");
	expect(said).toContain(
		"The 3 cases kept of intake are stale, recorded before the graph's data changed shape: run the graph again while recording to keep cases it can replay.",
	);
	const [intake, ...rest] = poolAt(3);
	const some = textOf(
		shown({ pool: [{ ...(intake as PoolGraph), stale: 3 }, ...rest] }),
	);
	expect(some).toContain("It drafts one from the 2 cases kept of application.");
});

test("V5-m4: a draft from an ended experiment's file says it is a new experiment from it, with its start line", () => {
	expect(opened(setupAt(4, { after: 3 }))).toContain(
		"a new experiment from experiments/intake.yaml (exp:3 ended)",
	);
	// one never started from another's file says nothing of it
	expect(opened(setupAt(4))).not.toContain("a new experiment from");
});
