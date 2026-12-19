// The start wizard (node-replay T10), view-only: a draft at each step (done, current, not reached with the agent's
// command as its hint), the person's ok in their words, a version starting with its seconds, the spend estimate.
import { expect, test } from "bun:test";
import {
	type ExperimentState,
	type HeldRubric,
	type InstanceState,
	type Rubric,
	WIZARD_STEPS,
	type WizardStep,
	type WizardView,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { ExperimentsInstance } from "./instance-context";
import {
	StartWizard,
	servingWordsOf,
	startSummaryOf,
	stepMarksOf,
	VersionCard,
} from "./start-wizard";

/** A draft whose steps before `open` are closed with the person's words. */
function draftAt(open: WizardStep): ExperimentState {
	const at = WIZARD_STEPS.indexOf(open);
	const rubric: Rubric = {
		criteria: [
			{
				name: "no foreign facts",
				asks: "Does every fact come from the source?",
				grader: "single",
				nodes: ["review"],
				scale: ["1", "2", "3", "4", "5"],
				threshold: { min: 4, share: 0.9 },
				guardrail: ["review"],
			},
		],
		at: "2026-12-18T10:01:00.000Z",
	};
	return {
		n: 3,
		address: "exp:3",
		question: "Fewer foreign facts?",
		phase: "draft",
		opened: "2026-12-18T10:00:00.000Z",
		steps: WIZARD_STEPS.map((step, index) => ({
			step,
			set: index <= at,
			...(index < at
				? { ok: "2026-12-18T10:01:00.000Z", words: `yes, ${step}` }
				: {}),
		})),
		open,
		rubrics:
			at >= 2
				? [
						{
							...rubric,
							n: 1,
							changes: [],
							...(at > 2 ? { words: "yes, rubric" } : {}),
						},
					]
				: [],
		toJudgeAgain: [],
		cases: { tuning: { tag: "t", count: 2, threads: 2, needed: 6 } },
		versions: [
			{ name: "original", commit: "a41c9e2aaaa", original: true },
			{ name: "v2", commit: "7d02b11bbbb", original: false },
		],
		...(at >= 2 ? { rubric } : {}),
		...(at >= 3 ? { mandate: { budget: 5, why: "a few rounds" } } : {}),
		spent: 0,
		samples: { own: 0, reused: 55 },
		asks: [],
		decisions: [],
		keeps: [],
	};
}

const viewOf = (experiment: ExperimentState): WizardView => ({
	experiment,
	node: { name: "review", graph: "application" },
	cases: [
		{
			name: "t-r41-s12",
			node: "review",
			namespace: "",
			sourceRun: "r41",
			calls: 4,
			set: "tuning",
		},
		{
			name: "t-r44-s3",
			node: "review",
			namespace: "",
			sourceRun: "r44",
			calls: 4,
			set: "tuning",
		},
	],
	recordings: 2,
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
	setup: {
		install: "pnpm install",
		serve: "pnpm exec langgraphjs dev --port {port}",
		copy: [".env"],
	},
	estimate: {
		perSample: 0.013,
		calls: 4,
		n: 3,
		samples: 6,
		total: 0.078,
		perVersion: 0.039,
	},
});

const render = (
	experiment: ExperimentState,
	instance?: Partial<InstanceState>,
) =>
	renderToStaticMarkup(
		<ExperimentsInstance.Provider
			value={(instance ?? null) as InstanceState | null}
		>
			<StartWizard view={viewOf(experiment)} />
		</ExperimentsInstance.Provider>,
	);

test("a draft at each step: steps before it done with the person's words, it current, later ones disabled with the agent's command", () => {
	for (const open of WIZARD_STEPS) {
		const marks = stepMarksOf(draftAt(open));
		const at = WIZARD_STEPS.indexOf(open);
		expect(marks.map((each) => each.mark)).toEqual(
			WIZARD_STEPS.map((_, index) =>
				index < at ? "done" : index === at ? "current" : "pending",
			),
		);
		const html = render(draftAt(open));
		expect(html).toContain('data-component="Stepper"');
		expect(html.match(/disabled=""/g)?.length ?? 0).toBe(
			WIZARD_STEPS.length - 1 - at,
		);
		expect(html).toContain('aria-current="step"');
	}
	const atRubric = render(draftAt("rubric"));
	expect(atRubric).toContain(
		"the agent has not reached this step: the agent asks your budget",
	);
	// the hint is a tooltip; the fixed text is the state alone (PO, T15)
	expect(atRubric).toContain('title="the agent asks for your ok"');
	// GP1 GUI-11: plain status words, never `open · set`
	expect(atRubric).toContain(">waiting for your ok</span></p>");
	expect(atRubric).not.toContain(">open<");
	expect(atRubric).toContain('data-component="RubricTable"');
	expect(atRubric).toContain("no foreign facts");
	expect(atRubric).toContain("must not worsen");
});

test("the cases step: figures, the node and tag, the replay chain, each case with its source run, calls and set", () => {
	const html = render(draftAt("cases"));
	expect(html).toContain('data-component="NodeCases"');
	expect(html).toContain('data-component="NodeCaseTable"');
	expect(html).toContain("t-r41-s12");
	expect(html).toContain("r44");
	expect(html).toContain("tuning set");
	expect(html).toContain('data-component="ReplayChain"');
	// two recorded runs: short of what a verdict needs, said beside the figure
	expect(html).toMatch(
		/<b>2<\/b><span>tuning set<span class="xw-short"[^>]*> · 6 needed</,
	);
});

test("the versions step: a card per version, a version starting with its seconds, the diff, the estimate and the setup", () => {
	const html = render(draftAt("versions"), {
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
	});
	expect(html).toContain('data-testid="version-card-original"');
	expect(html).toContain(":47411 · pinned");
	expect(html).toContain("55 samples reused");
	expect(html).toMatch(/starting 1[12] s/);
	expect(html).toContain("wt/review-per-id · 7d02b11");
	expect(html).toContain("packages/prompts/review.md");
	expect(html).toContain('data-component="SpendEstimate"');
	expect(html).toContain("$0.013");
	expect(html).toContain("a version, at n = 3");
	expect(html).toContain("6 samples to send now");
	expect(html).toContain("pnpm install");
	expect(servingWordsOf(undefined, 0)).toBe("not serving");
	// FIX5 NEW-6: a version whose worktree is gone says so
	expect(
		servingWordsOf({ name: "v3", original: false, state: "missing" }, 0),
	).toBe("missing: its worktree is gone");
	const stopped = renderToStaticMarkup(
		<VersionCard
			version={
				viewOf(draftAt("versions"))
					.versions[1] as WizardView["versions"][number]
			}
			now={0}
		/>,
	);
	expect(stopped).toContain("not serving");
});

test("the mandate step and the start: spend of budget and the cap; started on the person's yes", () => {
	const mandate = render(draftAt("mandate"), {
		spending: {
			cap: { dollars: 20, ok: "fine", at: "x", since: "x" },
			spent: { total: 2, experiments: 2, scratch: 0, labs: 0, recordings: 0 },
			left: 18,
		},
	});
	expect(mandate).toContain('data-component="MandateStep"');
	expect(mandate).toContain("$5.00");
	expect(mandate).toContain("left of the $20.00 cap");
	const started: ExperimentState = {
		...draftAt("start"),
		phase: "running",
		steps: WIZARD_STEPS.map((step) => ({
			step,
			set: true,
			ok: "x",
			words: step === "start" ? "go ahead" : `yes, ${step}`,
		})),
	};
	delete started.open;
	const html = render(started);
	expect(html).toContain("Experiment setup");
	expect(html).toContain('data-testid="started"');
	expect(html).toContain("go ahead");
	expect(html).not.toContain('disabled=""');
});

test("each rubric that held with its own words; a budget changed since with the words that changed it; what joined after an ok said", () => {
	const draft = draftAt("start");
	const [first] = draft.rubrics;
	const second = {
		...(first as HeldRubric),
		n: 2,
		words: "clearer now",
		criteria: (first as HeldRubric).criteria.map((each) => ({
			...each,
			asks: "Only its facts?",
		})),
	};
	const { open: _, ...running } = draft;
	const experiment: ExperimentState = {
		...running,
		phase: "running",
		rubric: second,
		rubrics: [first as HeldRubric, second],
		mandate: { budget: 9, why: "take more", changed: "x" },
		steps: WIZARD_STEPS.map((step) => ({
			step,
			set: true,
			ok: "x",
			words: step === "mandate" ? "take more" : `yes, ${step}`,
			...(step === "versions" ? { since: "2 versions" } : {}),
		})),
	};
	const at = (rubric: number) =>
		renderToStaticMarkup(
			<StartWizard view={viewOf(experiment)} rubric={rubric} />,
		);
	expect(at(1)).toContain("<q>yes, rubric</q>");
	expect(at(1)).toContain("Does every fact come from the source?");
	expect(at(1)).not.toContain("clearer now");
	expect(at(2)).toContain("<q>clearer now</q>");
	expect(at(2)).toContain("Only its facts?");
	expect(at(2)).not.toContain("yes, rubric");
	const marks = stepMarksOf(experiment);
	expect(marks.find(({ step }) => step === "versions")?.since).toBe(
		"2 versions",
	);
});

test("GP1 GUI-11: the start's own summary in a line", () => {
	expect(
		startSummaryOf({
			cases: { tuning: { tag: "t1" } },
			versions: [{ name: "original" }, { name: "v2" }],
			rubric: { criteria: [{}, {}, {}] },
			mandate: { budget: 0.5 },
		} as unknown as Parameters<typeof startSummaryOf>[0]),
	).toBe("cases t1 · versions original, v2 · 3 criteria · budget $0.50");
});
