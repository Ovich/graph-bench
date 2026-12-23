// The versions and one of them: their marks, what became of them, how far one under way is; what a version is read against;
// its results with the cases behind each number; the confidence interval read as the record says.
import { expect, test } from "bun:test";
import {
	type CaseSummary,
	type ComparisonState,
	type CriterionAsked,
	type CriterionVerdict,
	type OverviewExperiment,
	questionWordsOf,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { type CaseFilter, pairsKept, wentWords } from "./case-filters";
import { type CaseChoice, useCaseChoice } from "./case-list";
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
import { IntervalTip, readingOf } from "./interval-graph";
import { groupsOf } from "./questions";
import {
	figureOf,
	intervalWordsOf,
	resultOf,
	toldOf,
	tooFewWordsOf,
} from "./verdict-figures";
import {
	openingPlaceOf,
	placeOf,
	VersionList,
	VersionsPanel,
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

test("the versions newest first, a mark a question against the original, what became of each, how many comparisons it is in", () => {
	const html = listOf(experiment, "v2");
	const [head, v3, v2, original] = rowsOf(html);
	expect(textOf(head ?? "")).toBe("Version What changed tone length");
	expect(textOf(v3 ?? "")).toBe(
		"v3 warmer, and shorter ▲ 5 of 6 cases better on tone, sure · must not get worse: 1 got worse confirmed ▲ ▼",
	);
	expect(v3).toContain('title="held on the rest"');
	expect(v3).toContain(
		"tone: better. Score +66, confidence interval +8 to +100.",
	);
	expect(textOf(v2 ?? "")).toBe(
		"v2 warmer words ▲ 5 of 6 cases better on tone, sure · must not get worse: 1 got worse ▲ ▼",
	);
	expect(v2).toContain('aria-current="true"');
	// the original is what the others are read against: nothing of its own to open
	expect(textOf(original ?? "")).toBe("original");
	expect(html.match(/<button[^>]*data-testid="version-/g)).toHaveLength(2);
	// alone, how many comparisons each is in; beside an open one its panel says it
	const alone = rowsOf(listOf(experiment));
	expect(textOf(alone[0] ?? "")).toEndWith("length Comparisons");
	expect(textOf(alone[1] ?? "")).toEndWith("confirmed ▲ ▼ 3");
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
	expect(textOf(rowsOf(html)[1] ?? "")).toBe("v4 one warm line not judged");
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

function Opened() {
	return (
		<VersionPanel
			experiment={withReplays}
			detail={replayed}
			choice={useCaseChoice("v4", replayed.pairs, replayed.cases)}
			pair="p2"
			{...turns}
			onAddress={() => {}}
		/>
	);
}

test("its panel has every question and every case from the start, its replays to open; its result in the CLI's words, to judge (SH3-10, V6-1)", () => {
	const html = renderToStaticMarkup(<Opened />);
	expect(textOf(html)).toBe(
		"v4 ‹ 3 of 3 › × against original 1 comparison ▾ 30 pairs to label not judged Criterion Result Worse Same Better Score Confidence interval To improve 1 tone to judge Must not get worse 2 length to judge Cases 2 cases from 1 conversation · 3 replays show all · 3 by recorded name ↑ case · pair original → v4 tone length Δ c1 p1 not judged yet not judged yet p2 not judged yet not judged yet c2 p3 not replayed yet not replayed yet",
	);
	expect(html.match(/class="ab out to-come"/g)).toHaveLength(2);
	expect(html.match(/class="ab to-come" title="not judged yet"/g)).toHaveLength(
		4,
	);
	expect(html).toMatch(/aria-pressed="true" data-pair="p2"/);
	// its place is kept, and nobody sees it
	expect(html).toMatch(/class="xp-to-come" aria-hidden="true">1 comparison ▾/);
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

test("beside a case the same versions as a menu: names newest first, the open one marked, a dot on the one confirmed; not the original, nor one with nothing to open", () => {
	const held = {
		...withReplays,
		versions: [...withReplays.versions, versionNamed("v5")],
	};
	const html = menuOf(held, "v2");
	expect(
		[...html.matchAll(/data-testid="menu-(\w+)"/g)].map(([, name]) => name),
	).toEqual(["v4", "v3", "v2"]);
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

test("the panel over them: what it asks, its key figures, its cases and questions a press away", () => {
	const html = renderToStaticMarkup(
		<VersionsPanel
			experiment={{ ...experiment, final: "agent/send" }}
			onPlace={() => {}}
			onShown={() => {}}
			onAddress={() => {}}
		/>,
	);
	expect(textOf(html)).toContain(
		"Is the reply warmer? write → send 2 versions 6 cases $0.42 Questions",
	);
	expect(html).not.toContain("Which reads warmer?<");
});

test("how many are held back stands behind the cases' count, and how it ended in a word once it has", () => {
	const headOf = (more: Partial<OverviewExperiment>) =>
		renderToStaticMarkup(
			<VersionsPanel
				experiment={{ ...experiment, ...more }}
				onPlace={() => {}}
				onShown={() => {}}
				onAddress={() => {}}
			/>,
		);
	// T123, one unit (round 2 batch): worked on and held back both in conversations, as every verb counts them
	const held = { cases: 23, workedOn: 7, heldBack: 6, heldBackCases: 11 };
	expect(headOf(held)).toContain(
		'title="7 conversations to work on, 6 held back for the finish"',
	);
	expect(textOf(headOf(held))).toContain("7 conversations (+6 held back)");
	expect(headOf({})).not.toContain("to work on");
	expect(textOf(headOf({ cases: 8, recorded: 30 }))).toContain("8 of 30 cases");
	expect(textOf(headOf({ phase: "ended", ended: "finished" }))).toContain(
		"Is the reply warmer? finished",
	);
});

test("what a version is read against: the original first, held back its own, an older one only when it is the one shown", () => {
	const sides = (version: string, shown: number) =>
		sidesOf(experiment, version, shown).map(({ n }) => n);
	expect(sides("v3", 3)).toEqual([3, 5, 4]);
	expect(sides("v2", 6)).toEqual([6]);
	expect(sides("v2", 2)).toEqual([6, 2]);
	const list = renderToStaticMarkup(
		<ComparisonsGrid
			experiment={experiment}
			version="v2"
			shown={6}
			onComparison={() => {}}
		/>,
	);
	expect(
		[...list.matchAll(/comparison-(\d)"/g)].map(([, n]) => Number(n)),
	).toEqual([6, 4, 2]);
	expect(textOf(list)).toMatch(/original ▲ ▼ .* v3 against it ▲ ▼/);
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
		"v3 warmer, and shorter confirmed ‹ 2 of 2 › × against original original · confirmation v2 Code · 1 file 3 comparisons ▾ 30 pairs to label judged 18 Dec, 11:00",
	);
	for (const caveat of ["tried", "by chance", "missing", "Replayed with"]) {
		expect(said).not.toContain(caveat);
		expect(html).toContain(caveat);
	}
	// D2-1: none offered yet, their place kept, unread, for when they are
	expect(html).toContain(
		'<span class="xp-to-come" aria-hidden="true">30 pairs to label</span>',
	);
	expect(textOf(panelOf({}, { toLabel: 12 }))).toContain("12 pairs to label");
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
	expect(said).toContain("judging v3 · 3 of 8 judgments");
	expect(said).toContain("2 of 30 failed");
	expect(said).toContain("original: 1 of 30 failed");
	expect(said).toContain("a check did not run");
});

test("W-16: the head is its title, its links, the stage as it stands, then the table: no summary line", () => {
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
	expect(judged).not.toContain('data-component="VerdictLine"');
	expect(textOf(judged)).not.toContain("must not get worse:");
	// the stage track stays once done: the same rows in the same places in every state
	expect(judged).toContain('data-component="StageSteps"');
	expect(judged).toContain('data-component="StageLine"');
	expect(judged.indexOf("StageLine")).toBeLessThan(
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
		"Criterion Result Worse Same Better Score Confidence interval To improve 1 tone ▲ better 1 1 0 +66 Must not get worse 2 length ▼ worse −50",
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
	// the same in the list's tooltip, where its mark is
	const list = listOf({
		...experiment,
		comparisons: experiment.comparisons.map((each) =>
			each.a === "v2" ? { ...each, verdicts: [worse, length] } : each,
		),
	});
	expect(list).toContain(
		"tone: better. Score +66, confidence interval +8 to +100.\nAgainst v2: worse.",
	);
	expect(listOf(experiment)).not.toContain("Against v2");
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
	expect(textOf(gridOf([none]))).toContain("to judge");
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

test("a question that must not worsen and lost nothing reads no loss seen, as the CLI says it (SH3-10), in grey, what could still hide in its tooltip", () => {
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
		/class="xp-faint" title="0 of 12 cases got worse; the true loss could be up to 3[^"]*">= no loss seen</,
	);
	expect(html).toMatch(
		/class="xp-faint" title="2 of 12 cases got worse; the true loss could be up to 5[^"]*">~ can&#x27;t tell</,
	);
	expect(readingOf(kept)).toMatchObject({
		said: "None of the 12 cases got worse",
		word: "no loss seen",
	});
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
	const widest = "can&#x27;t tell · too few cases";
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
	const told = (more: Partial<CriterionVerdict>) => {
		const { said, word } = readingOf({ ...tone, ...more });
		return `${said}: ${word}`;
	};
	const touching = { value: 0.5, low: 0.3, high: 0.7 };
	expect(told({})).toBe("The interval is clear of no difference: better");
	expect(told({ winRate: touching, standing: "no clear difference" })).toBe(
		"The interval includes no difference: can't tell",
	);
	expect(
		told({
			winRate: touching,
			standing: "no clear difference",
			guardrail: "breached",
			moved: { up: 0, down: 6 },
		}),
	).toBe("6 cases got worse and 0 better, too many to be chance: worse");
	expect(told({ standing: "too few cases", n: 2 })).toBe(
		"5 of 2 conversations up, 1 down; a result needs 6: can't tell",
	);
	expect(toldOf(tone)).toBe(
		"tone: better. Score +66, confidence interval +8 to +100.",
	);
});

test("the graph larger: a dot a case, the highest pile kept in it, whose each side is, what the score averages", () => {
	const tipOf = (held: readonly CaseSummary[]) =>
		renderToStaticMarkup(
			<IntervalTip verdict={tone} cases={held} a="original" b="v3" />,
		);
	const html = tipOf(cases);
	expect(html.match(/<u style="/g)).toHaveLength(3);
	expect(textOf(html)).toContain(
		"original better no difference v3 better a case score, the average of their 2 conversations: +66 confidence interval: +8 to +100",
	);
	const many = tipOf(
		Array.from({ length: 40 }, (_, at) => ({
			...(cases[0] as CaseSummary),
			case: `c${at}`,
			conversation: `t${at}`,
		})),
	);
	const highest = Math.max(
		...[...many.matchAll(/bottom:([\d.]+)px/g)].map(([, at]) => Number(at)),
	);
	expect(highest).toBeLessThan(96);
	expect(textOf(many)).toContain("score, their average: +66");
});

test("V5-4: a question on too few cases reads the CLI's `can't tell · too few cases` as soon as a case counts", () => {
	const few: CriterionVerdict = {
		...tone,
		deltas: [{ case: "r1", delta: 1 }],
		standing: "too few cases",
		withinSpread: undefined,
		guardrail: undefined,
	};
	for (const answered of [few.answered, { count: 1, of: 8 }])
		expect(textOf(gridOf([{ ...few, answered }]))).toContain(
			"can&#x27;t tell · too few cases",
		);
});

test("D4-4: a question on too few cases has no score, and its result says why in its tooltip, as the CLI and the list do", () => {
	const few: CriterionVerdict = {
		...tone,
		standing: "too few cases",
		withinSpread: undefined,
		guardrail: undefined,
	};
	const html = gridOf([few]);
	expect(textOf(html)).toBe(
		"Criterion Result Worse Same Better Score Confidence interval 1 tone can&#x27;t tell · too few cases 1 1 0",
	);
	expect(html).toContain(`title="${tooFewWordsOf(few)}"`);
	expect(tooFewWordsOf(few)).toContain("a result needs");
});

test("D4-5: a version whose replays are still coming in opens at its replays, its real count, never at an earlier comparison's pairs", () => {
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
		version: "v2",
	});
	// its replays all in, at its result again
	expect(
		placeOf(experiment, {
			...replaying,
			stage: { at: 3, words: "judging v2", done: 0, of: 60 },
		}),
	).toEqual({ experiment: 1, comparison: 6 });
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
