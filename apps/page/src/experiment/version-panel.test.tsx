// The versions and one of them: their marks, what became of them, how far one under way is; what a version is read against;
// its results with the cases behind each number; the confidence interval read as the record says.
import { expect, test } from "bun:test";
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionAsked,
	type CriterionVerdict,
	type HeldRubric,
	type OverviewExperiment,
	type OverviewVerdict,
	type OverviewVersion,
	questionWordsOf,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { type CaseFilter, pairsKept, wentWords } from "./case-filters";
import { type CaseChoice, CaseList, useCaseChoice } from "./case-list";
import { ComparisonsGrid } from "./comparisons-run";
import { CriterionGrid } from "./criterion-grid";
import {
	answeredWordsOf,
	identifierOf,
	identifierWidthOf,
} from "./criterion-name";
import {
	cases,
	detail,
	experiment,
	length,
	replayed,
	tone,
	versionNamed,
} from "./experiment.fixture";
import { placeRead } from "./experiment-page";
import { IntervalTip, readsAs } from "./interval-tips";
import { OriginalPanel } from "./original-panel";
import { Rubric } from "./question-grid";
import { groupsOf } from "./questions";
import { figureOf, intervalWordsOf, resultOf, toldOf } from "./verdict-figures";
import {
	openingPlaceOf,
	placeOf,
	VersionList,
	VersionsPanel,
	versionColumnsOf,
	versionsListed,
} from "./version-list";
import { VersionMenu } from "./version-menu";
import { sidesOf, VersionPanel } from "./version-panel";

const choiceOf = (filter: CaseFilter = { all: true }): CaseChoice => ({
	filter,
	order: { by: { name: true }, lowestFirst: true },
	isUnderWay: false,
	waves: [],
	onFilter: () => {},
	onOrder: () => {},
});
const turns = { onTurn: () => {}, onPair: () => {}, onClose: () => {} };
const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.trim();
/** Each row's own markup, its opening tag cut. */
const rowsOf = (html: string) =>
	html
		.split("dg-row")
		.slice(1)
		.map((each) => `<${each.replace(/<[^>]*$/, "")}`);

const listOf = (held: OverviewExperiment, shown?: string) =>
	renderToStaticMarkup(
		<VersionList
			experiment={held}
			shown={shown}
			onPlace={() => {}}
			onShown={() => {}}
		/>,
	);

test("the versions newest first: what each changed and what got worse in red, its interval and its word on the question it is told by, what became of it", () => {
	const html = listOf(experiment, "v2");
	const [head, v3, v2, original] = rowsOf(html);
	expect(textOf(head ?? "")).toBe(
		"Version What changed Confidence interval Result",
	);
	expect(textOf(v3 ?? "")).toBe(
		"v3 warmer, and shorter confirmed must not get worse: 1 got worse ▲ better",
	);
	expect(v3).toContain('title="held on the rest"');
	expect(v3).toContain('class="xp-got-worse">must not get worse: 1 got worse<');
	expect(v3).toContain(
		'title="tone: better. Score +66, confidence interval +8 to +100."',
	);
	expect(textOf(v2 ?? "")).toBe(
		"v2 warmer words must not get worse: 1 got worse ▲ better",
	);
	expect(v2).toContain('aria-current="true"');
	expect(textOf(original ?? "")).toBe("original the code as it was");
});

test("the original's row opens on its cases; its axis is there from the start, its band once it was read against itself, its result never", () => {
	const [, , , bare] = rowsOf(listOf(experiment));
	expect(bare).toContain("IntervalPlot");
	expect(bare).not.toContain("NoiseBand");
	const itself = [{ ...tone, spread: { low: 0.4, high: 0.6 } }];
	const held = {
		...experiment,
		versions: experiment.versions.map((each) =>
			each.original ? { ...each, itself } : each,
		),
	};
	const html = listOf(held);
	const [, , , original] = rowsOf(html);
	expect(html).toMatch(/<button[^>]*data-testid="version-original"/);
	expect(original).toMatch(/NoiseBand" style="left:40%;width:2\d/);
	// neither bar nor score nor word: it is no result
	expect(original).not.toMatch(/<[ib] style/);
	expect(textOf(original ?? "")).toBe("original the code as it was");
	expect(placeOf(held, held.versions[0] as OverviewVersion)).toEqual({
		experiment: 1,
		version: "original",
	});
});

test("V1-45: the original judged against itself says so in its row, as a version does", () => {
	const versions = experiment.versions.map((each) =>
		each.original
			? {
					...each,
					progress: { doing: "judging" as const, done: 3, of: 8 },
					stage: { at: 3 as const, done: 3, of: 8, words: "judging" },
				}
			: each,
	);
	const row = rowsOf(listOf({ ...experiment, versions }))[3] ?? "";
	expect(textOf(row)).toBe("original the code as it was · judging");
	expect(row).toContain("IntervalPlot");
});

/** The first version's row of a list where its verdicts and itself read so. */
const rowWith = (
	verdicts: OverviewVerdict[],
	more: Partial<OverviewVersion> = {},
) =>
	rowsOf(
		listOf({
			...experiment,
			versions: [
				versionNamed("original"),
				versionNamed("v2", { why: "warmer words", result: 6, ...more }),
			],
			comparisons: experiment.comparisons.map((each) => ({
				...each,
				verdicts,
			})),
		}),
	)[1] ?? "";

/** Three conversations judged: its replays counted, no word said. */
const few: CriterionVerdict = {
	...tone,
	standing: "too few cases",
	n: 2,
	cases: 3,
	replays: { better: 8, same: 1, worse: 1 },
};

test("under six cases a version's row says how its replays went, with no word of the whole, its interval in no colour", () => {
	const row = rowWith([few, { ...length, replays: few.replays }]);
	expect(textOf(row)).toBe("v2 warmer words 8 better, 1 worse · 3 cases");
	expect(textOf(rowWith([{ ...few, n: 1, cases: 1 }]))).toBe(
		"v2 warmer words 8 better, 1 worse · 1 case",
	);
	expect(row).not.toContain("NoiseBand");
	expect(row).toMatch(/<i class="cut-high" style/);
	expect(row).not.toMatch(/interval-graph (ok|err)/);
	// one alone has no interval
	expect(rowWith([{ ...few, n: 1, cases: 1 }])).not.toMatch(/<[ib] style/);
	expect(
		resultOf({ ...few, replays: { better: 0, same: 3, worse: 0 } }).word,
	).toBe("no change");
	// from the sixth on, the interval's word alone, its band beside it whatever it holds
	const six = rowWith([{ ...tone, spread: { low: 0, high: 1 } }]);
	expect(textOf(six)).toBe("v2 warmer words ▲ better");
	expect(six).toContain("NoiseBand");
});

test("a version judged before the questions changed is tagged, one read against another says which", () => {
	expect(textOf(rowWith([tone], { earlierQuestions: true }))).toBe(
		"v2 warmer words earlier rubric ▲ better",
	);
	expect(textOf(rowWith([tone], { against: "v3" }))).toBe(
		"v2 warmer words · against v3 ▲ better",
	);
});

test("a version with the judges keeps its row: judging in place of its word, how far it is on its own panel", () => {
	const row = rowWith([tone, length], {
		progress: { doing: "judging", done: 3, of: 8 },
		stage: { at: 3, done: 3, of: 8, words: "judging v2 · 3 of 8 judgments" },
	});
	expect(textOf(row)).toBe("v2 warmer words · judging");
});

test("narrow, what each changed goes under its row, the interval and the word stay", () => {
	const keys = (isNarrow: boolean) =>
		versionColumnsOf(experiment, isNarrow).map(({ key }) => key);
	expect(keys(false)).toEqual(["version", "what", "interval", "result"]);
	expect(keys(true)).toEqual(["version", "interval", "result"]);
});

test("F9: a long stop takes no room from what the versions changed: over two lines it is as high as a row", () => {
	const widthsOf = (held: OverviewExperiment) =>
		versionColumnsOf(held, false).map(({ width }) => width);
	const stopped = versionNamed("v4", {
		stopped: {
			kind: "not started",
			words: "stopped · server didn't start: module not found",
			at: "2026-12-18T10:00:00.000Z",
		},
	});
	expect(
		widthsOf({ ...experiment, versions: [...experiment.versions, stopped] }),
	).toEqual(widthsOf(experiment));
	// the widest a list is beside a version open at 1920, its names and their padding taken off
	const [, , interval = 0, result = 0] = widthsOf(experiment);
	expect(597 - 78 - interval - result).toBeGreaterThanOrEqual(210);
});

const replaying = {
	at: 2 as const,
	done: 14,
	of: 30,
	unit: "replays" as const,
	words: "replaying v4 · 14 of 30 replays",
};

test("a version under way says how far it is in place of its marks; one never compared opens nothing", () => {
	const html = listOf({
		...experiment,
		versions: [
			...experiment.versions,
			versionNamed("v4", {
				why: "one warm line",
				progress: { doing: "replaying", done: 14, of: 30 },
				stage: replaying,
			}),
		],
	});
	expect(textOf(rowsOf(html)[1] ?? "")).toBe(
		"v4 one warm line replaying v4 · 14 of 30 replays",
	);
	expect(html).not.toMatch(/<button[^>]*version-v4/);
});

/** v4 tried as far as its replays. */
const withReplays: OverviewExperiment = {
	...experiment,
	versions: [
		...experiment.versions,
		versionNamed("v4", { why: "one warm line", unjudged: true }),
	],
};

test("a version replayed and not judged says so where its marks would be, and opens", () => {
	const html = listOf(withReplays, "v4");
	expect(textOf(rowsOf(html)[1] ?? "")).toBe("v4 one warm line · not judged");
	expect(html).toMatch(/<button[^>]*version-v4/);
	// its replays still coming in: how far they are, and what is in can be read
	const under = listOf({
		...withReplays,
		versions: withReplays.versions.map((each) =>
			each.unjudged
				? {
						...each,
						progress: { doing: "replaying" as const, done: 14, of: 30 },
						stage: replaying,
					}
				: each,
		),
	});
	expect(textOf(rowsOf(under)[1] ?? "")).toContain(
		"replaying v4 · 14 of 30 replays",
	);
	expect(under).toMatch(/<button[^>]*version-v4/);
});

function Opened({
	held = withReplays,
	read = replayed,
}: {
	held?: OverviewExperiment;
	read?: ComparisonDetail;
}) {
	return (
		<VersionPanel
			experiment={held}
			detail={read}
			choice={useCaseChoice("v4", read.pairs, read.cases)}
			pair="p2"
			{...turns}
			onAddress={() => {}}
		/>
	);
}

test("its panel has every question and every case from the start, its replays to open; its result in the CLI's words, not judged (SH3-10, V6-1)", () => {
	const html = renderToStaticMarkup(<Opened />);
	expect(textOf(html)).toBe(
		"v4 · not judged ‹ 3 of 3 › × against original 1 comparison ▾ 30 pairs to label not judged Criterion Result Worse Same Better Score Confidence interval tone · not judged Must not get worse length · not judged Cases 2 cases from 1 conversation show all · 3 by recorded name ↑ case · pair original → v4 tone length Δ c1 p1 not judged yet p2 not judged yet c2 p3 not replayed yet",
	);
	expect(html.match(/class="ab out to-come"/g)).toHaveLength(1);
	expect(html.match(/class="ab to-come" title="not judged yet"/g)).toHaveLength(
		2,
	);
	expect(html).toMatch(/aria-pressed="true" data-pair="p2"/);
});

test("F10: the comparison to come is counted from the start, its line in the list not judged and opening nothing", () => {
	const html = renderToStaticMarkup(
		<ComparisonsGrid
			experiment={withReplays}
			against="original"
			sides={[]}
			onComparison={() => {}}
		/>,
	);
	expect(textOf(rowsOf(html)[1] ?? "")).toMatch(/^original .*not judged$/);
	expect(rowsOf(html)[1]).not.toContain("<button");
	expect(html).not.toContain("data-testid");
});

test("a long run: the newest ten, any confirmed and the one open wherever they stand, the rest behind how many they are", () => {
	const versions = [
		versionNamed("original"),
		...Array.from({ length: 30 }, (_, at) =>
			versionNamed(
				`v${at + 2}`,
				at === 3 ? { decided: { kind: "confirmed", reason: "warmer" } } : {},
			),
		),
	];
	const { listed, earlier } = versionsListed(versions, "v9");
	expect(listed.map(({ name }) => name)).toEqual([
		...Array.from({ length: 10 }, (_, at) => `v${31 - at}`),
		"v9",
		"v5",
		"original",
	]);
	expect(earlier).toBe(18);
	const html = listOf({ ...experiment, versions }, "v9");
	expect(html).toMatch(/aria-expanded="false"[^>]*>\+18 earlier</);
	expect(listOf(experiment)).not.toContain("earlier");
});

const menuOf = (held: OverviewExperiment, shown?: string) =>
	renderToStaticMarkup(
		<VersionMenu
			experiment={held}
			shown={shown}
			onPlace={() => {}}
			onList={() => {}}
		/>,
	);

test("beside a case the same versions as a menu: names newest first, the open one marked, a dot on the one confirmed, the original last; not one with nothing to open", () => {
	const held = {
		...withReplays,
		versions: [...withReplays.versions, versionNamed("v5")],
	};
	const html = menuOf(held, "v2");
	expect(
		[...html.matchAll(/data-testid="menu-(\w+)"/g)].map(([, name]) => name),
	).toEqual(["v4", "v3", "v2", "original"]);
	expect(html).toMatch(/aria-current="true" data-testid="menu-v2"/);
	expect(html).toMatch(/class="confirmed"[^>]*data-testid="menu-v3"/);
	expect(html.match(/class="confirmed"/g)).toHaveLength(1);
	expect(html).toContain('aria-label="open the list of versions"');
	// as many as the list shows, the rest a press away in it
	expect(html).not.toContain(">…<");
	const many = Array.from({ length: 30 }, (_, at) =>
		versionNamed(`v${at + 2}`, { unjudged: true }),
	);
	const long = menuOf({ ...held, versions: many }, "v31");
	expect(long.match(/data-testid="menu-/g)).toHaveLength(10);
	expect(long).toMatch(/aria-label="20 more versions, in the list"[^>]*>…</);
});

test("the panel over them: what it asks, its key figures, its cases and rubric a press away", () => {
	const html = renderToStaticMarkup(
		<VersionsPanel
			experiment={{ ...experiment, final: "agent/send" }}
			onPlace={() => {}}
			onShown={() => {}}
		/>,
	);
	expect(textOf(html)).toContain(
		"Is the reply warmer? write → send 2 versions 6 of 6 cases $0.42 Rubric",
	);
	expect(html).not.toContain("Which reads warmer?<");
	// how many cases there are is read, not pressed: they stand on this screen (runs-cases-waves#D24)
	expect(html).toContain("<span>6 of 6 cases</span>");
});

test("the rubric in force; the sets before it by number, when each began in its tip, and none alone", () => {
	const rubricOf = (earlier?: HeldRubric[]) =>
		renderToStaticMarkup(
			<Rubric
				questions={experiment.questions}
				earlier={earlier}
				steps={{ workOn: "agent/write" }}
			/>,
		);
	const html = rubricOf([
		{ n: 1, at: experiment.at, criteria: [], changes: [] },
	]);
	expect(textOf(html)).toStartWith("rubric 1 in force Question Asks");
	expect(html).toMatch(/title="Used from [^"]+"[^>]*>rubric 1</);
	expect(html).toMatch(/aria-pressed="true"[^>]*>in force</);
	expect(html).toContain("Which reads warmer?");
	expect(rubricOf()).not.toContain("in force");
});

test("the cases' count is of the conversations there are, and how it ended in a word once it has", () => {
	const headOf = (more: Partial<OverviewExperiment>) =>
		textOf(
			renderToStaticMarkup(
				<VersionsPanel
					experiment={{ ...experiment, ...more }}
					onPlace={() => {}}
					onShown={() => {}}
				/>,
			),
		);
	expect(headOf({ cases: 9, recorded: 10 })).toContain("9 of 10 cases");
	// another experiment took its place: nothing is at work, as before
	expect(headOf({ phase: "ended", ended: "stopped" })).toBe(headOf({}));
	expect(headOf({ phase: "ended", ended: "finished" })).toContain(
		"Is the reply warmer? finished",
	);
});

test("what a version is read against: the original first, another version, its confirmation last; an older one only when it is the one shown; the list of them has the same", () => {
	const sides = (version: string, shown: number) =>
		sidesOf(experiment, version, shown).map(({ n }) => n);
	expect(sides("v3", 3)).toEqual([3, 4, 5]);
	expect(sides("v2", 6)).toEqual([6]);
	expect(sides("v2", 2)).toEqual([6, 2]);
	const list = renderToStaticMarkup(
		<ComparisonsGrid
			experiment={experiment}
			against="original"
			sides={sidesOf(experiment, "v2", 6)}
			shown={6}
			onComparison={() => {}}
		/>,
	);
	expect(
		[...list.matchAll(/comparison-(\d)"/g)].map(([, n]) => Number(n)),
	).toEqual([6]);
	expect(textOf(list)).toMatch(/original ▲ ▼/);
});

const panelOf = (
	changes: Partial<ComparisonState> = {},
	held: Partial<OverviewExperiment> = {},
) =>
	renderToStaticMarkup(
		<VersionPanel
			experiment={{ ...experiment, ...held }}
			detail={{ ...detail, comparison: { ...detail.comparison, ...changes } }}
			choice={choiceOf()}
			{...turns}
			onAddress={() => {}}
		/>,
	);

test("one version: what it changed, what it is read against, its code; nothing of how sure a result is but in tooltips", () => {
	const html = panelOf({
		tried: 3,
		triedSince: 2,
		byChance: "1 in 13",
		missing: [{ who: "v3", cases: ["c1"], short: [], of: 9 }],
	});
	const said = textOf(html);
	expect(said).toStartWith(
		"v3 warmer, and shorter confirmed ‹ 2 of 2 › × against original v2 original · confirmation Code · 1 file 3 comparisons ▾ judged 18 Dec, 11:00",
	);
	for (const caveat of ["tried", "by chance", "missing", "Replayed with"]) {
		expect(said).not.toContain(caveat);
		expect(html).toContain(caveat);
	}
	// D2-1: none offered yet, their place kept, unread, for when they are; once judged there is none to come
	expect(html).not.toContain("xp-to-come");
	const comparisons = experiment.comparisons?.map(
		({ judgedAt: _, ...each }) => each,
	);
	expect(panelOf({}, { comparisons })).toContain(
		'<span class="xp-to-come" aria-hidden="true">30 pairs to label</span>',
	);
	expect(textOf(panelOf({}, { toLabel: 12 }))).toContain("12 pairs to label");
	// judges asked and none has answered: its place alone; offered from the first answer on
	const answeredBy = (count: number) =>
		panelOf(
			{
				verdicts: [
					{ ...tone, answered: { count, of: 4 }, standing: "not judged yet" },
					{
						...length,
						answered: { count: 0, of: 4 },
						standing: "not judged yet",
					},
				],
			},
			{ comparisons, toLabel: 12 },
		);
	expect(textOf(answeredBy(0))).not.toContain("12 pairs to label");
	expect(answeredBy(0)).toContain("xp-to-come");
	expect(textOf(answeredBy(1))).toContain("12 pairs to label");
	// F6: on a version with nothing judged none is offered, their place kept
	expect(
		renderToStaticMarkup(<Opened held={{ ...withReplays, toLabel: 12 }} />),
	).toContain(
		'<span class="xp-to-come" aria-hidden="true">30 pairs to label</span>',
	);
});

test("judges still at work, replays that failed and a check that broke are said beside it", () => {
	const said = textOf(
		panelOf(
			{
				files: [
					{ path: "", answers: "", reading: "tone", items: 8, answered: 3 },
				],
				failures: [
					{ version: "v3", failed: 2, of: 30, why: ["TypeError"] },
					{ version: "original", failed: 1, of: 30, why: ["TypeError"] },
				],
				checksFailed: ["words: no such file"],
			},
			{
				comparisons: experiment.comparisons?.map(
					({ judgedAt: _, ...each }) => each,
				),
				phase: "running",
				versions: experiment.versions.map((each) =>
					each.name === "v3"
						? {
								...each,
								stage: {
									at: 3,
									done: 3,
									of: 8,
									unit: "judgments",
									words: "judging v3 · 3 of 8 judgments",
								},
							}
						: each,
				),
			},
		),
	);
	// T50: the five stages named at its head, the one under way with its count, and its words under them
	expect(said).toContain("judging 3 of 8 judgments");
	// W-15: a round still judging says when it started, never judged yet
	expect(said).toContain("started 18 Dec, 11:00");
	expect(said).not.toContain("judged 18 Dec");
	expect(said).toContain("judging · 3 of 8 judgments");
	expect(said).toContain("2 of 30 failed");
	expect(said).toContain("original: 1 of 30 failed");
	expect(said).toContain("a check did not run");
});

test("W-16: the head is its title, its links, the stages, then the table: no line between them", () => {
	const judged = panelOf(
		{},
		{
			phase: "ended",
			versions: experiment.versions.map((each) =>
				each.name === "v3"
					? { ...each, stage: { at: 5 as const, words: "v3 judged" } }
					: each,
			),
		},
	);
	expect(textOf(judged)).not.toContain("must not get worse:");
	// the stage track stays once done: the same rows in the same places in every state
	expect(judged).toContain('data-component="StageSteps"');
	expect(judged.indexOf("StageSteps")).toBeLessThan(
		judged.indexOf("CriterionGrid"),
	);
});

const gridOf = (verdicts: CriterionVerdict[], filter?: CaseFilter) =>
	renderToStaticMarkup(
		<CriterionGrid
			detail={{ ...detail, comparison: { ...detail.comparison, verdicts } }}
			choice={choiceOf(filter)}
			onShow={() => {}}
		/>,
	);

test("the results: one word a question in colour once settled, its score, its interval; what must not get worse apart", () => {
	const html = gridOf([tone, length]);
	expect(textOf(html)).toBe(
		"Criterion Result Worse Same Better Score Confidence interval tone ▲ better 1 1 0 +66 +8 to +100 Must not get worse length ▼ worse −50 −78 to −22",
	);
	expect(
		(
			[
				{ standing: "no clear difference" },
				{ standing: "too few cases" },
				{ standing: "not judged yet" },
				{ standing: "tied" },
				{ standing: "better" },
				{ standing: "worse" },
			] as const
		).map((each) => {
			const { word, tone: inColour } = resultOf(each);
			return `${word} ${inColour}`;
		}),
	).toEqual([
		"can't tell plain",
		// V5-4: too few can't tell, as show says it
		"can't tell plain",
		"judging plain",
		"same plain",
		"better ok",
		"worse err",
	]);
});

test("on few cases the bench's sentence stands between the stage and the questions, once, with nothing to press; without one, no band (D25)", () => {
	const said =
		"Only 2 cases. This can be luck. Try it on more: 6 cases of this experiment are left.";
	const opened = (fewCases?: string) =>
		renderToStaticMarkup(
			<Opened read={{ ...replayed, ...(fewCases ? { fewCases } : {}) }} />,
		);
	const html = opened(said);
	const band = '<p class="banner few-cases">';
	expect(html).toContain(`${band}${said}</p>`);
	expect(html.indexOf(band)).toBeGreaterThan(html.indexOf("StageSteps"));
	expect(html.indexOf(band)).toBeLessThan(html.indexOf("CriterionGrid"));
	expect(opened()).not.toContain("few-cases");
});

test("a question read otherwise against another version has a mark that goes there; none where both agree", () => {
	const worse: CriterionVerdict = { ...tone, standing: "worse" };
	const html = renderToStaticMarkup(
		<CriterionGrid
			detail={{
				...detail,
				comparison: {
					...detail.comparison,
					verdicts: [tone, length],
					beside: { version: "v2", n: 4, verdicts: [worse, length] },
				},
			}}
			choice={choiceOf()}
			onShow={() => {}}
			onBeside={() => {}}
		/>,
	);
	expect(
		html.match(/class="xp-beside" title="([^"]*)"/g)?.map((each) => each),
	).toEqual(['class="xp-beside" title="Against v2: worse."']);
});

test("a question answered in part reads as its result on what is in; none answered: no result", () => {
	const deltas = [{ case: "r1", delta: 1 }];
	const partly = { ...tone, deltas, answered: { count: 3, of: 12 } };
	expect(textOf(gridOf([partly]))).toBe(textOf(gridOf([tone])));
	const none: CriterionVerdict = {
		...partly,
		deltas: [],
		answered: { count: 0, of: 12 },
		standing: "not judged yet",
	};
	expect(textOf(gridOf([none]))).toContain("not judged");
});

test("a criterion is an identifier, never broken, as wide as its one line; its tooltip says what is asked and how it is answered", () => {
	expect(identifierOf("keeps to  the facts")).toBe("keeps-to-the-facts");
	expect(identifierWidthOf("rather receive")).toBe(Math.ceil(14 * 7.3));
	expect(
		[
			{ asks: "Which would you rather receive?", grader: "pairwise" },
			{ asks: "words 10-45", check: "words 10-45", grader: "programmatic" },
			{ asks: "./c.mjs 30", check: "./c.mjs 30", grader: "programmatic" },
		].map((each) => {
			const asked = each as CriterionAsked;
			return [questionWordsOf(asked), answeredWordsOf(asked)];
		}),
	).toEqual([
		["Which would you rather receive?", "Judges pick one of the two"],
		["10 to 45 words", "Checked by a program"],
		// the project's own, by its file and the limits it is given
		[undefined, "Checked by c.mjs · 30"],
	]);
});

test("a question that must not worsen and lost nothing reads no loss seen, as the CLI says it (SH3-10), in ink, its mark in grey, what could still hide in its tooltip", () => {
	const kept: CriterionVerdict = {
		...tone,
		reading: "facts",
		n: 12,
		cases: 12,
		moved: { up: 0, down: 0 },
		winRate: { value: 0.5, low: 0.4, high: 0.6 },
		standing: "no clear difference",
		guardrail: "no drop seen",
	};
	const wary: CriterionVerdict = {
		...kept,
		reading: "kind",
		moved: { up: 0, down: 2 },
		guardrail: "drop not clear",
	};
	const html = renderToStaticMarkup(
		<CriterionGrid
			detail={{
				...detail,
				couldHide: { facts: 3, kind: 5 },
				comparison: { ...detail.comparison, verdicts: [kept, wary] },
			}}
			choice={choiceOf()}
			onShow={() => {}}
		/>,
	);
	expect(html).toMatch(
		/<span title="0 of 12 cases got worse; the true loss could be up to 3[^"]*"><span class="xp-mute">= <\/span>no loss seen</,
	);
	expect(html).toMatch(
		/<span title="2 of 12 cases got worse; the true loss could be up to 5[^"]*"><span class="xp-mute">~ <\/span>can&#x27;t tell</,
	);
	expect(readsAs(kept)).toBe("No loss seen: none of the 12 cases got worse.");
	expect(toldOf(kept)).toBe(
		"facts: no loss seen. Score 0, confidence interval −20 to +20.",
	);
});

test("the Result column holds room for its widest words from the first replay on: nothing moves as they change (SH3-10)", () => {
	const room = /class="xp-room" data-room="([^"]*)"/g;
	const roomsIn = (html: string) =>
		[...html.matchAll(room)].map(([, each]) => each);
	const waiting = renderToStaticMarkup(<Opened />);
	const judged = renderToStaticMarkup(
		<CriterionGrid detail={detail} choice={choiceOf()} onShow={() => {}} />,
	);
	const widest = "88 better, 88 worse";
	expect(roomsIn(waiting)).toEqual([widest, widest]);
	expect(roomsIn(judged)).toEqual(detail.comparison.verdicts.map(() => widest));
});

test("what you finally see comes first, and then what is improved has its name too", () => {
	const seen = { ...tone, reading: "answers", nodes: ["send"] };
	const names = (final?: string) =>
		groupsOf([tone, length, seen], {
			workOn: "agent/write",
			...(final ? { final } : {}),
		}).map(
			({ name, rows }) =>
				`${name ?? "-"}: ${rows.map(({ reading }) => reading).join(", ")}`,
		);
	expect(names("agent/send")).toEqual([
		"What you see: answers",
		"To improve: tone",
		"Must not get worse: length",
	]);
	expect(names()).toEqual([
		"To improve: tone, answers",
		"Must not get worse: length",
	]);
	expect(names("agent/write")).toEqual(names());
	// all asked at one step, whichever: what must not worsen still stands apart, as the questions' own table has it
	const atEnd = [tone, length].map((each) => ({ ...each, nodes: ["send"] }));
	expect(
		groupsOf(atEnd, { workOn: "agent/write", final: "agent/send" }).map(
			({ name, rows }) => [name, rows.length],
		),
	).toEqual([
		["To improve", 1],
		["Must not get worse", 1],
	]);
	// what confirms a version reads the first questions too: told apart, whatever they are asked of
	const first = { ...seen, reading: "answers (first)" };
	expect(
		groupsOf(
			[seen, tone, first],
			{ workOn: "agent/write", final: "agent/send" },
			({ reading }) => reading === "answers (first)",
		).map(({ name }) => name),
	).toEqual(["What you see", "To improve", "As first asked"]);
});

test("a number opens the cases behind it, a conversation's together; a zero opens nothing; the one shown is pressed", () => {
	const html = gridOf([tone]);
	expect(html).toContain('aria-label="tone: 1 same"');
	expect(html).toContain('aria-label="tone: 1 worse"');
	expect(html).toContain('<span class="xp-zero">0</span>');
	const same = { went: "same", on: "tone" } as const;
	expect(gridOf([tone], same)).toMatch(
		/aria-pressed="true" aria-label="tone: 1 same"/,
	);
	const kept = (filter: CaseFilter) =>
		pairsKept(filter, detail.pairs, cases).map((each) => each.case);
	expect(kept(same)).toEqual(["c1", "c2"]);
	expect(wentWords(same, cases)).toBe("1 conversation, 2 cases");
	expect(kept({ went: "worse", on: "tone" })).toEqual(["c3"]);
	expect(wentWords({ went: "worse", on: "tone" }, cases)).toBe("1 case");
	expect(kept({ went: "better", on: "tone" })).toEqual([]);
});

test("figures: a real minus, a small difference never written as none, an interval in words", () => {
	const graded = {
		...tone,
		grader: "single" as const,
		winRate: undefined,
		difference: { value: 0.03, low: -0.1, high: 0.16 },
	};
	// one unit whatever answered: a change from −100 to +100, a grade over the 4 points it can move
	expect([figureOf(graded), intervalWordsOf(graded)]).toEqual([
		"+1",
		"−2 to +4",
	]);
	expect(
		figureOf({ ...length, difference: { value: 0.004, low: 0, high: 1 } }),
	).toBe("+0.4");
	expect([figureOf(tone), intervalWordsOf(tone)]).toEqual([
		"+66",
		"+8 to +100",
	]);
	expect([figureOf(length), intervalWordsOf(length)]).toEqual([
		"−50",
		"−78 to −22",
	]);
	expect(toldOf({ ...tone, winRate: undefined, standing: "tied" })).toBe(
		"tone: same.",
	);
});

test("the interval is read as the record says, never from the bar alone", () => {
	const told = (more: Partial<CriterionVerdict>) =>
		readsAs({ ...tone, ...more });
	const touching = { value: 0.5, low: 0.3, high: 0.7 };
	expect(told({})).toBe("Better: the interval's low end is above 0.");
	expect(told({ winRate: touching, standing: "no clear difference" })).toBe(
		"Can't tell: the interval reaches across 0.",
	);
	expect(
		told({
			winRate: touching,
			standing: "no clear difference",
			guardrail: "breached",
			moved: { up: 0, down: 6 },
		}),
	).toMatch(/^Worse: 6 \w+ got worse and 0 better, too many to be chance\.$/);
	expect(toldOf(tone)).toBe(
		"tone: better. Score +66, confidence interval +8 to +100.",
	);
});

test("an interval pointed at: whose it is, its result, the noise band, why it reads so, how the cases went", () => {
	const tipOf = (more: Partial<CriterionVerdict>, a = "original", b = "v3") =>
		textOf(
			renderToStaticMarkup(
				<IntervalTip
					verdict={{ ...tone, ...more }}
					cases={cases}
					a={a}
					b={b}
				/>,
			),
		);
	expect(tipOf({ spread: { low: 0.4, high: 0.6 } })).toBe(
		"tone · v3 against the original result +66 (+8 to +100) noise band −20 to +20 Between the two marks: how far the original moves against itself on these conversations. reads Better: the interval&#x27;s low end is above 0. cases 1 worse · 1 same · 0 better, of 2",
	);
	expect(tipOf({}, "v1")).toStartWith("tone · v3 against v1");
	// the original's own: its band and no result, or that there is none yet
	expect(tipOf({}, "original", "original")).toBe(
		`tone · the original against itself A noise band needs 2 cases.`,
	);
});

test("under six cases every column stands from the first judgment: its score, and from the second its interval (D25)", () => {
	const html = gridOf([few]);
	expect(textOf(html)).toBe(
		"Criterion Result Worse Same Better Score Confidence interval tone 8 better, 1 worse 1 1 8 +66 +8 to +100",
	);
	expect(html).not.toContain("NoiseBand");
	// one alone: its score, no interval nor line, said in its cell
	const one = gridOf([{ ...few, n: 1, cases: 1 }]);
	expect(textOf(one)).toEndWith("1 1 8 +66 needs 2 cases");
	expect(one).not.toContain("IntervalPlot");
	// so wide it passes both ends: a line of its own kind, never a full one
	const wide = { value: 0.8, low: -0.4, high: 2 };
	expect(gridOf([{ ...few, winRate: wide }])).toContain(
		'<i class="cut-low cut-high" style="left:0%;width:100%"',
	);
	// only cases picked by name: the same columns, labelled
	expect(textOf(gridOf([{ ...few, isPicked: true }]))).toBe(
		"Criterion Result picked Worse Same Better Score Confidence interval tone 8 better, 1 worse 1 1 8 +66 +8 to +100",
	);
	expect(readsAs(few)).toBe("");
	expect(textOf(html)).not.toContain("few");
	const kept = (filter: CaseFilter, held = cases) =>
		pairsKept(filter, detail.pairs, held).map((each) => each.case);
	// c1 all better, c2 all worse, c3 a quarter
	expect(kept({ replayWent: "better", on: "tone" })).toEqual(["c1"]);
	expect(kept({ replayWent: "worse", on: "tone" })).toEqual(["c2", "c3"]);
	expect(kept({ replayWent: "same", on: "tone" })).toEqual([]);
	// one picked is in no count while there are others, and the whole of it when alone
	const picked = cases.map((each) =>
		each.case === "c2" ? { ...each, picked: true as const } : each,
	);
	expect(kept({ replayWent: "worse", on: "tone" }, picked)).toEqual(["c3"]);
	expect(
		kept({ replayWent: "worse", on: "tone" }, [
			picked[1] as (typeof picked)[number],
		]),
	).toEqual(["c2"]);
});

test("no verdict on a question: not judged, and why in its tooltip", () => {
	const html = gridOf([
		{ ...tone, noVerdict: "its reader found nothing in any output of v3" },
	]);
	expect(textOf(html)).toContain("tone · not judged");
	expect(html).toContain("its reader found nothing in any output of v3");
});

function Cases({
	picked,
	disputed,
}: {
	picked: readonly string[];
	disputed: readonly string[];
}) {
	const held = cases.map((each) =>
		picked.includes(each.case)
			? { ...each, picked: true as const, unstable: true }
			: each,
	);
	return (
		<CaseList
			pairs={detail.pairs}
			cases={held}
			threads={picked.length ? 1 : 2}
			disputed={disputed}
			a="original"
			b="v3"
			unanswered="not judged yet"
			questions={new Map()}
			choice={useCaseChoice("v3", detail.pairs, held)}
			onPair={() => {}}
		/>
	);
}
const casesOf = (picked: readonly string[], disputed: readonly string[] = []) =>
	renderToStaticMarkup(<Cases picked={picked} disputed={disputed} />);

test("a case where what the right answer is is unclear is marked beside its name", () => {
	expect(casesOf([], ["c2"])).toMatch(
		/data-case="c2"(?:(?!data-case).)*>disputed</,
	);
	expect(casesOf([], ["c2"]).match(/>disputed</g)).toHaveLength(1);
	expect(casesOf([])).not.toContain("disputed");
});

test("a picked case is marked, and out of the count once others are counted", () => {
	const one = casesOf(["c3"]);
	expect(textOf(one)).toContain("2 cases from 1 conversation, 1 picked");
	expect(textOf(one)).toMatch(/c3 ± picked/);
	expect(one.match(/>picked</g)).toHaveLength(1);
	expect(textOf(casesOf(["c1", "c2", "c3"]))).toContain("conversation, picked");
	expect(casesOf([])).not.toContain("picked");
});

test("the original opened: the code as it was against itself, its four steps, its own answers with no result, its cases with its replays", () => {
	const held: OverviewExperiment = {
		...experiment,
		versions: experiment.versions.map((each) =>
			each.original
				? {
						...each,
						stage: {
							at: 5 as const,
							words: "original judged",
							times: [
								{
									at: 3 as const,
									name: "judging",
									done: 24,
									of: 24,
									startedAt: experiment.at,
									endedAt: experiment.at,
								},
							],
						},
					}
				: each,
		),
	};
	const itself: ComparisonDetail = {
		...detail,
		a: "original",
		b: "original",
		versions: {},
		comparison: {
			...detail.comparison,
			a: "original",
			b: "original",
			selfCheck: true,
			// as it is served: against itself no question has a guard to break
			verdicts: [
				{ ...tone, spread: { low: 0.4, high: 0.6 } },
				{ ...length, guardrail: undefined },
			],
		},
		pairs: detail.pairs.map((each) => ({ ...each, readings: [] })),
		cases: cases.map((each) => ({ ...each, deltas: [] })),
	};
	const html = renderToStaticMarkup(
		<OriginalPanel
			experiment={held}
			original={versionNamed("original", held.versions[0])}
			detail={itself}
			choice={choiceOf()}
			{...turns}
		/>,
	);
	const said = textOf(html);
	expect(said).toStartWith(
		"original the code as it was × against itself judged",
	);
	expect(said).toMatch(
		/judged 18 Dec, 11:00 your app not seen yet conversations 6 recorded original replays done/,
	);
	// a version is there: none is to come
	expect(said).not.toMatch(/confirmation|better|one change/);
	expect(said).toMatch(
		/Criterion By The original tone judge .* Must not get worse length check/,
	);
	// no pair of its replays judged: no question named over its cases, no difference
	expect(said).toEndWith("case · pair its replays");
});

test("V1-49: the original's own panel, no line at work on it: its replays box says the count and no time", () => {
	const boxIn = (progress?: OverviewVersion["progress"]) => {
		const versions = experiment.versions.map((each) =>
			each.original
				? {
						...each,
						...(progress ? { progress } : {}),
						stage: {
							at: 1 as const,
							words: "original replays",
							done: 7,
							of: 27,
							times: [
								{
									at: 1 as const,
									name: "original replays",
									done: 7,
									of: 27,
									startedAt: experiment.at,
								},
							],
						},
					}
				: each,
		);
		const html = renderToStaticMarkup(
			<OriginalPanel
				experiment={{ ...experiment, versions }}
				original={versionNamed("original", versions[0])}
				detail={{ ...detail, a: "original", b: "original", versions: {} }}
				choice={choiceOf()}
				{...turns}
			/>,
		);
		return /<div class="(\w*)"[^>]*><b>original replays<\/b><span class="count">7 of 27 replays(<span class="stage-time")?/
			.exec(html)
			?.slice(1);
	};
	expect(boxIn({ doing: "replaying", done: 7, of: 27 })).toEqual([
		"now",
		'<span class="stage-time"',
	]);
	expect(boxIn()).toEqual(["", undefined as unknown as string]);
});

test("a version's first stage is its start", () => {
	const html = panelOf(
		{},
		{
			versions: experiment.versions.map((each) =>
				each.name === "v3"
					? { ...each, stage: { at: 5 as const, words: "v3 judged" } }
					: each,
			),
		},
	);
	expect(textOf(html)).toContain("start done");
	expect(textOf(html)).not.toContain("dry run");
});

test("V1-4: a judged version whose new wave is still coming in opens at the result it has", () => {
	const replaying = versionNamed("v2", {
		why: "warmer words",
		result: 6,
		stage: {
			at: 2,
			words: "replaying v2 · 380 of 480 replays",
			done: 380,
			of: 480,
			unit: "replays",
		},
	});
	expect(placeOf(experiment, replaying)).toEqual({
		experiment: 1,
		comparison: 6,
	});
	// nothing of it judged yet: its replays
	expect(placeOf(experiment, { ...replaying, unjudged: true })).toEqual({
		experiment: 1,
		version: "v2",
	});
});

test("V1-7: a confirmed version opens on what confirmed it", () => {
	const confirmed = versionNamed("v2", { result: 6, confirmation: 9 });
	expect(placeOf(experiment, confirmed)).toEqual({
		experiment: 1,
		comparison: 9,
	});
});

test("D4-5: a try ended with no judge at work on it, nothing of it judged: it opens at its replays, their real count, its cells not judged yet", () => {
	// `try v1 --replays 30` ended with no judge at work on it: a comparison drawn before it holds 3 replays a case, none answered
	const ended = versionNamed("v2", {
		result: 6,
		unjudged: true,
		stage: { at: 3, words: "judging v2 · 0 of 60 judgments", done: 0, of: 60 },
	});
	expect(placeOf(experiment, ended)).toEqual({ experiment: 1, version: "v2" });
	// its judges at work on it: at its comparison, its pairs with the judges
	expect(
		placeOf(experiment, {
			...ended,
			progress: { doing: "judging", done: 0, of: 60 },
		}),
	).toEqual({ experiment: 1, comparison: 6 });
});

test("an experiment opened from the list opens at its newest version, one with nothing to read yet passed over; with none, on its versions alone", () => {
	const v1 = versionNamed("v1", { result: 6 });
	const replayed = versionNamed("v2", { unjudged: true });
	const justAsked = versionNamed("v3", {});
	const opening = (...versions: (typeof v1)[]) =>
		openingPlaceOf({ ...experiment, comparisons: [], versions });
	expect(opening(v1)).toEqual({ experiment: 1, comparison: 6 });
	expect(opening(v1, replayed)).toEqual({ experiment: 1, version: "v2" });
	expect(opening(v1, justAsked)).toEqual({ experiment: 1, comparison: 6 });
	expect(opening()).toEqual({ experiment: 1 });
});

test("V1-4: a page left open on a result moves to the new wave's once it is judged; a pair being read stays", () => {
	const place = { experiment: 1, comparison: 2 };
	expect(placeRead(experiment, place)).toEqual(place);
	const [comparison] = experiment.comparisons;
	if (!comparison) throw new Error("no comparison");
	const after = {
		...experiment,
		comparisons: [{ ...comparison, n: 6, tookOn: [2] }],
	};
	expect(placeRead(after, place)).toEqual({ experiment: 1, comparison: 6 });
	const pair = { ...place, pair: "p3" };
	expect(placeRead(after, pair)).toEqual(pair);
});
