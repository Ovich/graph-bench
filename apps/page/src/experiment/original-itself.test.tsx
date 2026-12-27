// The original against itself, on the screen a version is read on, from `start` on (runs-cases-waves#D18): cases first,
// then replays, then answers; two replays of the same code, so nothing better or worse; then what comes next.
import { expect, test } from "bun:test";
import type {
	ComparisonDetail,
	CriterionVerdict,
	OverviewExperiment,
	PairDetail,
	PairReadingSummary,
	PairRow,
	SampleView,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { useCaseChoice } from "./case-list";
import {
	beforeAnyVersion,
	detail,
	questions,
	versionNamed,
} from "./experiment.fixture";
import { ExperimentPage } from "./experiment-page";
import { OriginalPanel } from "./original-panel";
import { replaysAnswerOf } from "./pair-answer";
import { PairView } from "./pair-view";
import { openingPlaceOf, VersionsPanel } from "./version-list";

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();
const nothing = () => {};

const recorded = (said: string) => ({
	opens: said,
	said,
	at: "2026-12-18T11:00:00.000Z",
});
/** The original as it is served before anything is replayed: two cases played, nothing asked of them. */
const played: ComparisonDetail = {
	a: "original",
	b: "original",
	experiment: detail.experiment,
	versions: {},
	pairs: [],
	cases: ["c1", "c2"].map((name) => ({
		case: name,
		pairs: 0,
		deltas: [],
		spread: { value: 0 },
		unstable: false,
		recorded: recorded(`said in ${name}`),
	})),
	conversations: 2,
};
const rows: PairRow[] = [
	{
		id: "p1",
		case: "c1",
		replays: [1, 2],
		readings: [
			{ reading: "tone", grader: "pairwise", bShare: 1 },
			{ reading: "length", grader: "programmatic", a: 1, b: 0 },
		],
	},
	{ id: "p3", case: "c1", replays: [3], readings: [] },
];

function Panel(props: {
	itself: ComparisonDetail;
	experiment?: OverviewExperiment;
}) {
	const { itself, experiment = beforeAnyVersion } = props;
	return (
		<OriginalPanel
			experiment={experiment}
			original={versionNamed("original")}
			detail={itself}
			choice={useCaseChoice(
				"original",
				itself.pairs,
				itself.cases,
				undefined,
				experiment.everyCase,
			)}
			onPair={nothing}
			onClose={nothing}
		/>
	);
}
const panelOf = (
	itself: Partial<ComparisonDetail>,
	experiment: Partial<OverviewExperiment> = {},
) =>
	renderToStaticMarkup(
		<Panel
			itself={{ ...played, ...itself }}
			experiment={{ ...beforeAnyVersion, ...experiment }}
		/>,
	);

test("from the list and at its own address an experiment without a version opens on the original", () => {
	expect(openingPlaceOf(beforeAnyVersion)).toEqual({
		experiment: 7,
		version: "original",
	});
	const html = renderToStaticMarkup(
		<ExperimentPage
			experiment={beforeAnyVersion}
			place={{ experiment: 7 }}
			liveSeq={0}
			onAddress={nothing}
		/>,
	);
	expect(html).toContain('data-testid="panel-version"');
	expect(html).toMatch(/data-testid="version-original"[^>]*aria-current/);
});

test("the cases with a run stand under the questions before any replay, each with what was said", () => {
	const html = panelOf({});
	expect(html).toContain('data-component="CriterionGrid"');
	expect(textOf(html)).toContain("Cases 2 cases");
	expect(html.match(/data-component="CaseGrid"/g)).toHaveLength(2);
	expect(textOf(html)).toContain("“said in c2”");
	expect(html).not.toContain("data-pair=");
});

test("none has a run yet: each by its name and what it should show; an empty list, where they come; no question, no grid of them", () => {
	const none = { cases: [], conversations: 0 };
	const saidOf = (everyCase: OverviewExperiment["everyCase"]) =>
		textOf(
			panelOf(
				{
					...none,
					experiment: {
						...detail.experiment,
						rubric: { ...detail.experiment.rubric, criteria: [] },
					},
				},
				{ recorded: 0, everyCase },
			),
		);
	const said = saidOf([
		{ case: "refund-refused", shows: "a refund the rules forbid" },
		{ case: "empty-order" },
	]);
	expect(said).toEndWith(
		"2 with no run yet 1 refund-refused a refund the rules forbid no run yet 2 empty-order no run yet",
	);
	expect(said).not.toContain("Criterion");
	expect(saidOf([])).toEndWith(
		"Cases The cases come here, one row each: the inputs to your graph, by name.",
	);
});

test("a question's result is the original's own count; none where sides are compared", () => {
	const html = panelOf({
		pairs: rows,
		answers: { length: { yes: 9, of: 14 } },
	});
	const [, tone, , length] = html
		.split('<div class="dg-row')
		.slice(1)
		.map(textOf);
	expect(length).toContain("9 of 14 yes");
	expect(tone).not.toMatch(/\d of \d/);
	// a check that gives a share has an average of its own
	expect(
		textOf(
			panelOf({ pairs: rows, answers: { length: { mean: 0.64, of: 48 } } }),
		),
	).toContain("64 % on average");
});

test("a graded criterion of the original: its average of 5, never of its replays, hollow on the scale from 1 to 5 with its noise band", () => {
	const graded: CriterionVerdict = {
		nodes: ["write"],
		n: 2,
		cases: 2,
		moved: { up: 0, down: 0 },
		reading: "tone",
		grader: "single",
		standing: "no clear difference",
		answered: { count: 48, of: 48 },
		deltas: [{ case: "c1", delta: 0 }],
		sides: { a: 3.4, b: 3.4 },
		difference: { value: 0, low: -0.4, high: 0.4 },
		spread: { low: -0.2, high: 0.2 },
	};
	const html = panelOf({
		pairs: rows,
		answers: { tone: { mean: 3.4, of: 48 } },
		comparison: {
			...detail.comparison,
			a: "original",
			b: "original",
			selfCheck: true,
			verdicts: [graded],
		},
	});
	const text = textOf(html);
	expect(text).toContain("Graded 1 to 5 1 2 3 4 5");
	expect(text).toContain("3.40 of 5");
	expect(text).not.toContain("of 48");
	const plot = html.split('data-component="GradePlot"')[1] ?? "";
	expect(plot).toContain('<em style="left:60%"></em>');
	// from 3.2 to 3.6
	expect(plot).toMatch(/NoiseBand" style="left:5(5|4\.9)[^"]*;width:(10|9\.9)/);
	// neither a second grade nor an interval: it has no result
	expect(plot.split("</button>")[0]).not.toMatch(/<[ib] style/);
});

test("judged against itself, each criterion with a band shows it and no result, a check's too; none before its answers are in; its column there throughout", () => {
	const reads = {
		nodes: ["write"],
		n: 2,
		cases: 2,
		moved: { up: 0, down: 0 },
		standing: "no clear difference" as const,
		answered: { count: 4, of: 4 },
		deltas: [{ case: "c1", delta: 0 }],
	};
	const verdicts: CriterionVerdict[] = [
		{
			...reads,
			reading: "tone",
			grader: "pairwise",
			winRate: { value: 0.6, low: 0.4, high: 0.8 },
			spread: { low: 0.31, high: 0.69 },
		},
		{
			...reads,
			reading: "length",
			grader: "programmatic",
			difference: { value: 0, low: -0.1, high: 0.1 },
			spread: { low: -0.1, high: 0.1 },
		},
		{ ...reads, reading: "exact", grader: "pairwise" },
	];
	const htmlOf = (
		more: Partial<CriterionVerdict>,
		experiment: Partial<OverviewExperiment> = {},
	) =>
		panelOf(
			{
				pairs: rows,
				answers: { length: { yes: 30, of: 30 } },
				comparison: {
					...detail.comparison,
					a: "original",
					b: "original",
					selfCheck: true,
					verdicts: verdicts.map((each) => ({ ...each, ...more })),
				},
			},
			experiment,
		);
	const plotsIn = (html: string) =>
		html.match(/data-component="IntervalPlot"/g) ?? [];
	const judged = htmlOf({});
	expect(plotsIn(judged)).toHaveLength(verdicts.length);
	expect(judged.match(/data-component="NoiseBand"/g)).toHaveLength(
		verdicts.filter(({ spread }) => spread).length,
	);
	// neither a line nor a score: chance alone gave them
	expect(judged).not.toMatch(/<[ib] style/);
	expect(textOf(judged)).toContain("30 of 30 yes");
	const judging = htmlOf(
		{ answered: { count: 1, of: 4 } },
		{
			now: {
				what: "judging",
				on: "original",
				since: "2026-12-18T11:00:00.000Z",
			},
		},
	);
	expect(plotsIn(judging)).toHaveLength(verdicts.length);
	expect(judging).not.toContain('data-component="NoiseBand"');
});

test("two replays of the same code: neither better nor worse, named by their number, marked where they differ; no Δ", () => {
	const html = panelOf({
		pairs: rows,
		cases: played.cases.map((each) => ({
			...each,
			deltas: [{ reading: "tone", delta: 1 }],
		})),
	});
	expect(html).toContain('aria-label="differs: replay 2">≠<');
	expect(html).not.toMatch(/class="ab [ab]\b/);
	expect(html).not.toContain("Δ");
	const [pick, check] = rows[0]?.readings ?? [];
	expect(replaysAnswerOf(pick!, [3, 4])).toMatchObject({
		words: "replay 4",
		lean: "differs",
	});
	expect(replaysAnswerOf(check!, [1, 2]).lean).toBe("differs");
	expect(replaysAnswerOf({ ...check!, b: 1 }, [1, 2])).toMatchObject({
		lean: "t",
	});
});

const sampleOf = (k: number): SampleView => ({
	id: `exp:7/c1/original/${k}`,
	case: "c1",
	version: "original",
	commit: "7d02b11aaaa",
	nodes: [{ node: "write", output: `answer ${k}` }],
	calls: [],
	cost: 0.001,
	cache: { read: 0, write: 0 },
	ms: 1200,
	at: "2026-12-18T11:00:00.000Z",
});
const pairOf = (row: PairRow | undefined, pair: Partial<PairDetail>) =>
	renderToStaticMarkup(
		<PairView
			pair={{ id: "p1", case: "c1", sources: {}, judgements: [], ...pair }}
			a="original"
			b="original"
			replays={row?.replays}
			node="write"
			readings={row?.readings}
			isAsked
			questions={new Map(questions.map((each) => [each.name, each]))}
		/>,
	);

test("a pair opened: its two replays by number, over the judges' table that names them so", () => {
	const html = pairOf(rows[0], { a: sampleOf(1), b: sampleOf(2) });
	const said = textOf(html);
	expect(said).toContain("original · replay 1");
	expect(said).toContain("original · replay 2");
	expect(said).toContain("tone replay 2");
	expect(html).toContain('data-component="JudgesWords"');
	expect(html).not.toMatch(/<code class="xp-(ok|err)"/);
});

test("the replay left over: its side, the other empty and why, no table", () => {
	const html = pairOf(rows[1], { a: sampleOf(3) });
	const said = textOf(html);
	expect(said).toContain("original · replay 3");
	expect(said).toContain("No second replay to judge it against.");
	expect(html).not.toContain('data-component="JudgesWords"');
});

test("the replay left over is judged on what needs no second one: its answer alone; side by side it is not compared; not judged only what no judge has answered (D29)", () => {
	const ofOne = (more: Partial<PairReadingSummary>) =>
		replaysAnswerOf({ reading: "q", grader: "yes or no", ...more }, [3]);
	expect(ofOne({ a: 1 })).toMatchObject({
		words: "yes",
		lean: "t",
	});
	expect(ofOne({ a: 1 }).title).toBe("q: Judges answered yes for replay 3.");
	expect(ofOne({}).words).toBe("not judged");
	expect(ofOne({ grader: "pairwise" }).words).toBe("not compared");
	expect(ofOne({ grader: "pairwise" }).title).toBe(
		"q: not compared. This criterion compares two replays, and this one has no second beside it.",
	);
	const html = pairOf(
		{
			id: "p3",
			case: "c1",
			replays: [3],
			readings: [
				{ reading: "tone", grader: "pairwise" },
				{ reading: "length", grader: "programmatic", a: 1 },
			],
		},
		{ a: sampleOf(3) },
	);
	expect(textOf(html)).toMatch(/tone not compared .*length ✓/);
});

test("what comes next stands over the original only once the bench says so, dashed, no place to open", () => {
	const listOf = (more: Partial<OverviewExperiment>) =>
		renderToStaticMarkup(
			<VersionsPanel
				experiment={{ ...beforeAnyVersion, ...more }}
				onPlace={nothing}
				onShown={nothing}
			/>,
		);
	expect(listOf({})).not.toContain("comes next");
	expect(listOf({ nextToCome: "v1" })).not.toContain("comes next");
	const html = listOf({ nextToCome: "v1", questions });
	expect(textOf(html)).toMatch(
		/v1 one change, on the same cases comes next original your app when this started · origina/,
	);
	expect(html).toMatch(/<div class="dg-row to-come"[^>]*version-v1/);
});
