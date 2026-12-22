// What an experiment is made of, as its setup shows it: its cases on either side, its questions as each set of them had
// them.
import { expect, test } from "bun:test";
import type {
	ExperimentState,
	HeldRubric,
	SetupView,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { ExperimentSetup } from "./experiment-setup";

const questions = (n: number, asks: string): HeldRubric => ({
	n,
	at: `2026-12-18T1${n}:00:00.000Z`,
	criteria: [
		{
			name: "no foreign facts",
			asks,
			grader: "single",
			nodes: ["review"],
			scale: ["1", "2", "3", "4", "5"],
			guardrail: true,
		},
	],
	changes: [],
});

const caseNamed = (name: string, set: "tuning" | "test") => ({
	name,
	node: "review",
	namespace: "",
	sourceRun: name,
	calls: 4,
	set,
});

const viewOf = (more: Partial<ExperimentState> = {}): SetupView => ({
	experiment: {
		n: 3,
		address: "exp:3",
		question: "Customers learn when their order arrives",
		phase: "running",
		opened: "2026-12-18T10:00:00.000Z",
		workOn: "application/review",
		by: {},
		versions: [],
		rubric: questions(1, "Does every fact come from the source?"),
		disputed: ["r44"],
		cases: {
			tuning: { count: 12, threads: 9, needed: 6 },
			test: { count: 6, threads: 6, needed: 6 },
		},
		rubrics: [questions(1, "Does every fact come from the source?")],
		spent: 0.42,
		samples: { own: 36, reused: 55 },
		decisions: [],
		...more,
	},
	node: { name: "review", graph: "application" },
	cases: [
		caseNamed("r41", "tuning"),
		caseNamed("r44", "tuning"),
		caseNamed("r45", "test"),
	],
	recordings: 18,
});

const render = (view: SetupView, rubric?: number) =>
	renderToStaticMarkup(
		<ExperimentSetup view={view} rubric={rubric} onAddress={() => {}} />,
	);

test("the cases: how many on either side and from how many conversations, each with its run and set, a disputed one marked", () => {
	const html = render(viewOf());
	expect(html).toContain("<b>12</b><span>worked on · 9 conversations</span>");
	expect(html).toContain("<b>6</b><span>held back</span>");
	expect(html).toContain("<b>18</b><span>recorded runs</span>");
	expect(html).toContain("<b>$0.42</b><span>spent</span>");
	expect(html).toMatch(/<code>r44<\/code>(?:(?!r45).)*>disputed</);
	expect(html.match(/>disputed</g)).toHaveLength(1);
	expect(html).toMatch(/Worked on.*r41.*r44.*Held back.*r45/);
});

test("the questions: those in force, or as an earlier set had them when it is asked for", () => {
	const view = viewOf({
		rubrics: [
			questions(1, "Does every fact come from the source?"),
			questions(2, "Only its facts?"),
		],
	});
	const now = render(view);
	expect(now).toContain("Only its facts?");
	expect(now).not.toContain("Does every fact come from the source?");
	expect(now).toContain("Must not get worse");
	expect(now).toContain("judges, 1 to 5");
	expect(render(view, 1)).toContain("Does every fact come from the source?");
});

test("nothing in it asks for anything: no step, no ok, no budget", () => {
	const html = render(viewOf());
	expect(html).not.toMatch(/waiting|your ok|agreed|mandate|draft/i);
});

test("W-13: its grids keep to the setup's width, a wide one sideways within itself, never past the page's right edge", async () => {
	const sheet = await Bun.file(
		new URL("./experiment-setup.css", import.meta.url),
	).text();
	// a grid track sized by its content would grow to the widest question's words, past the wrap's max-width
	for (const each of ["xw-wrap", "xw-step"])
		expect([
			each,
			new RegExp(`\\.${each} \\{([^}]*)\\}`).exec(sheet)?.[1] ?? "",
		]).toEqual([
			each,
			expect.stringContaining("grid-template-columns: minmax(0, 1fr)"),
		]);
});
