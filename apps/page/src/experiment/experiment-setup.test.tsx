// What an experiment is made of, as its setup shows it: its cases on either side, its versions, its questions as each set of
// them had them.
import { expect, test } from "bun:test";
import type {
	ExperimentState,
	HeldRubric,
	InstanceState,
	SetupView,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import {
	ExperimentSetup,
	servingWordsOf,
	VersionCard,
} from "./experiment-setup";
import { ExperimentsInstance } from "./instance-context";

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
			guardrail: ["review"],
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
		disputed: ["r44"],
		cases: {
			tuning: { count: 12, threads: 9, needed: 6 },
			test: { count: 6, threads: 6, needed: 6 },
		},
		rubrics: [questions(1, "Does every fact come from the source?")],
		spent: 0.42,
		samples: { own: 36, reused: 55 },
		decisions: [],
		keeps: [],
		...more,
	},
	node: { name: "review", graph: "application" },
	cases: [
		caseNamed("r41", "tuning"),
		caseNamed("r44", "tuning"),
		caseNamed("r45", "test"),
	],
	recordings: 18,
	versions: [
		{
			name: "original",
			ref: "main",
			commit: "a41c9e2aaaa",
			original: true,
			changes: [],
			reused: 55,
		},
		{
			name: "v2",
			ref: "wt/review-per-id",
			commit: "7d02b11bbbb",
			why: "Review returns one answer per item id.",
			original: false,
			changes: [{ path: "packages/prompts/review.md", added: 11, removed: 6 }],
		},
	],
});

const render = (
	view: SetupView,
	more: { rubric?: number; instance?: Partial<InstanceState> } = {},
) =>
	renderToStaticMarkup(
		<ExperimentsInstance.Provider
			value={(more.instance ?? null) as InstanceState | null}
		>
			<ExperimentSetup view={view} rubric={more.rubric} />
		</ExperimentsInstance.Provider>,
	);

test("the cases: how many on either side and from how many conversations, each with its run and set, a disputed one marked", () => {
	const html = render(viewOf());
	expect(html).toContain("<b>12</b><span>worked on · 9 conversations</span>");
	expect(html).toContain("<b>6</b><span>held back</span>");
	expect(html).toContain("<b>18</b><span>recorded runs</span>");
	expect(html).toContain("<b>$0.42</b><span>spent</span>");
	expect(html).toMatch(/<code>r44<\/code> <span[^>]*>disputed</);
	expect(html.match(/>disputed</g)).toHaveLength(1);
	expect(html).toMatch(/r45.*held back/);
});

test("the versions: a card each, a server starting with its seconds, its change and what it is", () => {
	const html = render(viewOf(), {
		instance: {
			versions: [
				{ name: "original", original: true, port: 47411, state: "ready" },
				{
					name: "v2",
					original: false,
					port: 47412,
					state: "starting",
					since: new Date(Date.now() - 12_000).toISOString(),
				},
			],
		},
	});
	expect(html).toContain('data-testid="version-card-original"');
	expect(html).toContain("55 samples reused");
	expect(html).toMatch(/starting 1[12] s/);
	expect(html).toContain("wt/review-per-id · 7d02b11");
	expect(html).toContain("Review returns one answer per item id.");
	expect(html).toContain("packages/prompts/review.md");
	expect(servingWordsOf(undefined, 0)).toBe("not serving");
	// FIX5 NEW-6: a version whose worktree is gone says so
	expect(
		servingWordsOf({ name: "v3", original: false, state: "missing" }, 0),
	).toBe("missing: its worktree is gone");
	const [, stopped] = viewOf().versions;
	expect(
		renderToStaticMarkup(
			<VersionCard
				version={stopped as SetupView["versions"][number]}
				now={0}
			/>,
		),
	).toContain("not serving");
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
	expect(now).toContain("must not worsen");
	expect(render(view, { rubric: 1 })).toContain(
		"Does every fact come from the source?",
	);
});

test("nothing in it asks for anything: no step, no ok, no budget", () => {
	const html = render(viewOf());
	expect(html).not.toMatch(/waiting|your ok|agreed|mandate|draft/i);
});
