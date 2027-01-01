// The versions and one of them: their marks, what became of them, how far one under way is; what a version is read against;
// its results with the cases behind each number; the confidence interval read as the record says.
import { expect, test } from "bun:test";
import {
	type ComparisonDetail,
	type ComparisonState,
	type CriterionAsked,
	type CriterionVerdict,
	type HeldRubric,
	type OverviewComparison,
	type OverviewExperiment,
	type OverviewVerdict,
	type OverviewVersion,
	questionWordsOf,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { type CaseFilter, pairsKept } from "./case-filters";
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
import {
	figureOf,
	gradesOf,
	intervalWordsOf,
	overallOf,
	resultOf,
	toldOf,
} from "./verdict-figures";
import {
	openingPlaceOf,
	placeOf,
	VersionList,
	VersionsPanel,
	versionColumnsOf,
	versionsListed,
} from "./version-list";
import { VersionMenu } from "./version-menu";
import { comparisonsOf, sidesOf, VersionPanel } from "./version-panel";

const choiceOf = (filter: CaseFilter = { all: true }): CaseChoice => ({
	filter,
	order: { by: { name: true }, lowestFirst: true },
	isUnderWay: false,
	listed: [],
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

/** A version's squares, by side: `tone` better, `length` worse. */
const squaresOf = (row = "") => {
	const [, told] = /class="version-chart" role="img" aria-label="([^"]*)"/.exec(
		row,
	) ?? [undefined, undefined];
	return told;
};

test("the versions newest first: what each came to over every criterion and against which version, what it changed, what became of it", () => {
	const html = listOf(experiment, "v2");
	const [head, v3, v2, original] = rowsOf(html);
	expect(textOf(head ?? "")).toBe("Version cases judged worse better");
	// a loss is never hidden behind a gain, and is named by its square
	expect(textOf(v3 ?? "")).toBe(
		"v3 ± mixed against original warmer, and shorter confirmed",
	);
	expect(v3).toContain('title="held on the rest"');
	expect(squaresOf(v3)).toBe("better: tone; worse: length");
	expect(v3).toMatch(/<i title="length: worse\.[^"]*It must not get worse\."/);
	expect(v3).toContain(
		'<i title="tone: better. Score +66, confidence interval +8 to +100."',
	);
	expect(textOf(v2 ?? "")).toBe("v2 ± mixed against original warmer words");
	expect(v2).toContain('aria-current="true"');
	expect(textOf(original ?? "")).toBe(
		"original your app when this started · origina",
	);
});

test("the original's row opens on its cases and has no result, read against itself or judged now (runs-cases-waves#D37)", () => {
	const itself = [{ ...tone, spread: { low: 0.4, high: 0.6 } }];
	for (const more of [
		{},
		{ itself },
		{
			itself,
			progress: { doing: "judging" as const, done: 3, of: 8 },
			stage: { at: 3 as const, done: 3, of: 8, words: "judging" },
		},
	]) {
		const held = {
			...experiment,
			versions: experiment.versions.map((each) =>
				each.original ? { ...each, ...more } : each,
			),
		};
		const html = listOf(held);
		const [, , , original = ""] = rowsOf(html);
		expect(html).toMatch(/<button[^>]*data-testid="version-original"/);
		expect(textOf(original)).toBe(
			"original your app when this started · origina",
		);
		expect(original).toContain('<span class="version-chart"></span>');
		expect(placeOf(held, held.versions[0] as OverviewVersion)).toEqual({
			experiment: 1,
			version: "original",
		});
	}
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

/** Two cases judged: the interval says no clear difference. */
const few: CriterionVerdict = {
	...tone,
	standing: "no clear difference",
	n: 2,
	cases: 3,
	winRate: { value: 0.8, low: 0.3, high: 1 },
	went: { better: 8, same: 1, worse: 1 },
};

test("under six cases a version's row has its result as any other: a dot on the line, then a square", () => {
	const row = rowWith([few]);
	expect(textOf(row)).toBe("v2 ~ can&#x27;t tell from original warmer words");
	expect(squaresOf(row)).toBe("no criterion clearly changed");
	expect(row).toContain("<b></b>");
	const six = rowWith([tone]);
	expect(textOf(six)).toBe("v2 ▲ better than original warmer words");
	expect(squaresOf(six)).toBe("better: tone");
});

test("runs-cases-waves#D43: a version has its result from its first case judged on, while judging goes on too, and says on how many", () => {
	const partly = (judged: number) => ({
		stands: [
			...Array(judged).fill("judged"),
			...Array(16 - judged).fill("not tried"),
		],
		progress: { doing: "judging" as const, done: 3, of: 8 },
	});
	const none = rowWith([], { unjudged: true, ...partly(0) });
	expect(textOf(none)).toBe("v2 · judging 0 of 16 warmer words");
	expect(none).toContain('<span class="version-chart"></span>');
	const one = rowWith([{ ...few, n: 1, cases: 1 }], partly(1));
	expect(textOf(one)).toBe(
		"v2 ~ can&#x27;t tell from original 1 of 16 warmer words",
	);
	const six = rowWith([{ ...tone, n: 6, cases: 6 }], partly(6));
	expect(textOf(six)).toBe("v2 ▲ better than original 6 of 16 warmer words");
	for (const row of [none, one, six])
		expect(row).not.toMatch(/too few|needs|first look/);
});

test("what a version came to: better or worse with nothing against it, mixed with both, the same only where every criterion is", () => {
	const standing = (...all: OverviewVerdict["standing"][]) =>
		all.map((each, at) => ({ ...tone, reading: `q${at}`, standing: each }));
	const said = (...all: OverviewVerdict["standing"][]) =>
		overallOf(standing(...all))?.against;
	expect(said("better", "no clear difference")).toBe("better than");
	expect(said("worse", "tied")).toBe("worse than");
	expect(said("better", "better", "better", "worse")).toBe("mixed against");
	expect(said("tied", "tied")).toBe("same as");
	expect(said("tied", "no clear difference")).toBe("can't tell from");
	// one not judged yet, or whose reader found nothing, says nothing
	expect(said("better", "not judged yet")).toBe("better than");
	expect(said("not judged yet")).toBeUndefined();
	expect(
		overallOf([{ ...tone, noVerdict: "nothing to read" }]),
	).toBeUndefined();
});

/** The rows of a list whose v2 was judged on the rubric as it was, by their words. */
const onEarlier = (
	verdicts: OverviewVerdict[],
	more: Partial<OverviewVersion> = {},
) =>
	rowsOf(
		listOf({
			...experiment,
			versions: [
				versionNamed("original"),
				versionNamed("v2", {
					why: "warmer words",
					result: 6,
					earlierQuestions: true,
					...more,
				}),
				versionNamed("v3", { why: "shorter", unjudged: true }),
			],
			comparisons: experiment.comparisons.map((each) => ({
				...each,
				verdicts,
			})),
		}),
	)
		.slice(1)
		.map(textOf);

test("versions judged before the rubric changed stand apart, said once over them; one read against another says which", () => {
	expect(onEarlier([tone])).toEqual([
		"v3 · not judged shorter",
		"On an earlier rubric",
		"v2 ▲ better than original warmer words",
		"Compared with",
		"original your app when this started · origina",
	]);
	expect(textOf(rowWith([tone], { against: "v3" }))).toBe(
		"v2 ▲ better than v3 warmer words",
	);
	// before a result, what it is to be read against stands with what it changed
	expect(textOf(rowWith([], { against: "v3", unjudged: true }))).toBe(
		"v2 · not judged warmer words against v3",
	);
	// told by the criteria it was judged on, in the rubric still or not
	expect(onEarlier([{ ...tone, reading: "kept short" }])[2]).toBe(
		"v2 ▲ better than original warmer words",
	);
});

test("judged again on a changed rubric, a version stands among those of the new one from the start, told by what its judges answer now", () => {
	const rowsAt = (
		done: number,
		anew: OverviewVerdict[] | undefined,
		isAtWork = true,
	) =>
		rowsOf(
			listOf({
				...experiment,
				versions: [
					versionNamed("original"),
					versionNamed("v2", {
						why: "warmer words",
						result: 6,
						...(anew ? { judgedAnew: 7 } : {}),
						earlierQuestions: true,
						...(isAtWork
							? { progress: { doing: "judging" as const, done, of: 6 } }
							: {}),
						stage: { at: 3, done, of: 6, words: "" },
					}),
					versionNamed("v3", {
						why: "shorter",
						result: 6,
						earlierQuestions: true,
					}),
				],
				comparisons: [6, 7].map((n) => ({
					...(experiment.comparisons[0] as OverviewComparison),
					n,
					verdicts: n === 7 && anew ? anew : [tone],
				})),
			}),
		)
			.slice(1)
			.map(textOf);
	const earlier = [
		"On an earlier rubric",
		"v3 ▲ better than original shorter",
		"Compared with",
		"original your app when this started · origina",
	];
	const level = { ...tone, reading: "level", standing: "worse" as const };
	// from its line's start, its judges' files not drawn yet: it goes up once, never back down
	expect(rowsAt(0, undefined)).toEqual([
		"v2 · judging warmer words",
		...earlier,
	]);
	expect(rowsAt(0, [level])).toEqual(["v2 · judging warmer words", ...earlier]);
	expect(rowsAt(2, [level])).toEqual([
		"v2 ▼ worse than original warmer words",
		...earlier,
	]);
	// its line stopped before the end: what it came to on the earlier one is its result still
	expect(rowsAt(2, [level], false)[2]).toBe(
		"v2 ▲ better than original warmer words",
	);
});

test("a question added since a version was judged is in its table as one to come, the original's too, the numbers of the others kept; not once the experiment ended", () => {
	const added = {
		name: "keeps to its room",
		nodes: ["write"],
		asks: "./room.mjs",
		grader: "programmatic" as const,
		check: "./room.mjs",
		guardrail: true,
	};
	const saidOn = (phase: "running" | "ended", rubricNow = 2) => {
		const its = {
			...detail,
			experiment: {
				...detail.experiment,
				phase,
				rubric: {
					...detail.experiment.rubric,
					criteria: [added, ...detail.experiment.rubric.criteria],
				},
			},
			comparison: { ...detail.comparison, rubric: 1, rubricNow },
		} as ComparisonDetail;
		const [original = versionNamed("original")] = experiment.versions;
		return [
			<VersionPanel
				key="v"
				onAddress={() => {}}
				{...turns}
				experiment={experiment}
				detail={its}
				choice={choiceOf()}
			/>,
			<OriginalPanel
				key="o"
				{...turns}
				experiment={experiment}
				original={original}
				detail={{ ...its, a: "original", b: "original" }}
				choice={choiceOf()}
			/>,
		].map((panel) => {
			const [, table = ""] =
				/data-component="CriterionGrid"(.*?)<\/section>/s.exec(
					renderToStaticMarkup(panel),
				) ?? [];
			return {
				toCome: [
					.../class="dg-row to-come" data-line="([^"]*)"/g[Symbol.matchAll](
						table,
					),
				].map(([, name]) => name),
				isSaid: /Added since.*keeps-to-its-room.*not judged/s.test(table),
				numbers: [...table.matchAll(/class="criterion-n">(\d*)</g)].map(
					([, n]) => n,
				),
			};
		});
	};
	const before = saidOn("running", 1);
	for (const [at, now] of saidOn("running").entries()) {
		expect(now.toCome).toEqual(["keeps to its room"]);
		expect(now.isSaid).toBe(true);
		expect(now.numbers.filter(Boolean)).toEqual(
			before[at]?.numbers.filter(Boolean) as string[],
		);
	}
	for (const each of [...before, ...saidOn("ended")])
		expect(each.toCome).toEqual([]);
});

test("figures of an earlier rubric are said to be that at the head of the table and of the cases, the original's too; of the one in force nothing is said", () => {
	const saidOn = (rubricNow: number) => {
		const its = {
			...detail,
			comparison: { ...detail.comparison, rubric: 1, rubricNow },
		} as ComparisonDetail;
		const [original = versionNamed("original")] = experiment.versions;
		return [
			<VersionPanel
				key="v"
				onAddress={() => {}}
				{...turns}
				experiment={experiment}
				detail={its}
				choice={choiceOf()}
			/>,
			<OriginalPanel
				key="o"
				{...turns}
				experiment={experiment}
				original={original}
				detail={{ ...its, a: "original", b: "original" }}
				choice={choiceOf()}
			/>,
		].map((panel) => {
			const html = renderToStaticMarkup(panel);
			const [, table = "", list = ""] =
				/data-component="CriterionGrid"(.*?)data-line.*class="cases-h"(.*?)data-component="CasePick"/s.exec(
					html,
				) ?? [];
			return [table, list].map((head) => head.includes("earlier rubric"));
		});
	};
	expect(saidOn(2)).toEqual([
		[true, true],
		[true, true],
	]);
	expect(saidOn(1)).toEqual([
		[false, false],
		[false, false],
	]);
});

test("no result in a word while none of its replays is judged on every criterion, one criterion's answers in or not", () => {
	const at = (done: number, more: Partial<OverviewVersion> = {}) =>
		textOf(
			rowWith([tone], {
				progress: { doing: "judging", done, of: 6 },
				stage: { at: 3, done, of: 6, words: "" },
				...more,
			}),
		);
	expect(at(0)).toStartWith("v2 · judging");
	expect(at(1)).toStartWith("v2 ▲ better");
	expect(at(0, { progress: undefined })).toStartWith("v2 · not judged");
});

test("a version with the judges keeps its row and its result; judged for the first time, that it is judging", () => {
	const row = rowWith([tone], {
		progress: { doing: "judging", done: 3, of: 8 },
		stage: {
			at: 3,
			done: 3,
			of: 8,
			words: "judging v2 · 3 of 8 replays judged",
		},
	});
	expect(textOf(row)).toBe("v2 ▲ better than original warmer words");
	const none = {
		...tone,
		standing: "not judged yet" as const,
		winRate: undefined,
	};
	expect(
		textOf(rowWith([none], { progress: { doing: "judging", done: 3, of: 8 } })),
	).toBe("v2 · judging warmer words");
});

test("a row says on how many of the cases it was judged, each stand in its tooltip; the same columns however wide the list", () => {
	expect(versionColumnsOf(experiment).map(({ key }) => key)).toEqual([
		"version",
		"chart",
	]);
	const row = rowWith([tone], {
		stands: [...Array(8).fill("judged"), ...Array(4).fill("not tried")],
	});
	expect(textOf(row)).toBe("v2 ▲ better than original 8 of 12 warmer words");
	expect(row).toContain('title="8 judged, 4 not tried by v2"');
});

const replaying = {
	at: 2 as const,
	done: 14,
	of: 30,
	unit: "replays" as const,
	words: "replaying v4 · 14 of 30 replays",
};

test("a version under way says how many of its cases run; one never compared opens nothing", () => {
	const html = listOf({
		...experiment,
		versions: [
			...experiment.versions,
			versionNamed("v4", {
				why: "one warm line",
				progress: { doing: "replaying", done: 14, of: 30 },
				stage: replaying,
				stands: ["judged", "in this wave", "in this wave", "not tried"],
			}),
		],
	});
	expect(textOf(rowsOf(html)[1] ?? "")).toBe(
		"v4 1 of 4 replayed one warm line",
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
	expect(textOf(rowsOf(html)[1] ?? "")).toBe("v4 · not judged one warm line");
	expect(html).toMatch(/<button[^>]*version-v4/);
	// its replays still coming in: what is in can be read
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
		"v4 · not judged ‹ 3 of 3 › × against original 1 comparison ▾ 30 pairs to label not judged Criterion By Result Worse Same Better Score Confidence interval on 0 of 2 cases 1 tone judge · not judged – – – – Must not get worse 2 length check · not judged – – – – No criterion is graded. Grades from 1 to 5 also show how good each version is, and by how much. copy for your agent Cases 2 cases show all · 3 pairs by list name ↑ case · replay original → v4 1 2 Δ 1 c1 1 in, not judged 2 in, not judged 2 c2 1 not replayed yet",
	);
	expect(html.match(/class="ab out to-come"/g)).toHaveLength(3);
	expect(
		html.match(/class="ab out to-come" title="in, not judged"/g),
	).toHaveLength(2);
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

test("those stopped too early are one row, folded, unfolded where one is open; each crossed out, and opens on what it had; the newest tried is still where the experiment opens", () => {
	const stopped = versionNamed("v3", {
		why: "the day last",
		unjudged: true,
		isStoppedEarly: true,
	});
	const tried = {
		...experiment,
		versions: ["original", "v2", "v4"].map((name) => versionNamed(name)),
		stoppedEarly: [stopped],
	};
	const namesIn = (html: string) =>
		[...html.matchAll(/data-testid="versions?-([^"]+)"/g)].map(
			([, name]) => name,
		);
	const folded = listOf(tried);
	expect(namesIn(folded)).toEqual(["v4", "v2", "stopped", "original"]);
	expect(folded).toMatch(/versions-stopped"[^>]*aria-expanded="false"/);
	expect(textOf(folded)).toMatch(/1 stopped ?v3/);
	const html = listOf(tried, "v3");
	expect(namesIn(html)).toEqual(["v4", "v2", "stopped", "v3", "original"]);
	expect(html.match(/version-says stopped-early/g)).toHaveLength(1);
	expect(textOf(html)).toMatch(/v3 stopped .*the day last/);
	expect(placeOf(tried, stopped)).toEqual({
		experiment: tried.n,
		version: "v3",
	});
	expect(openingPlaceOf(tried)).not.toMatchObject({ version: "v3" });
	// with no replay in either
	const { unjudged: _, ...empty } = stopped;
	expect(placeOf({ ...tried, comparisons: [] }, empty)).toMatchObject({
		version: "v3",
	});
	// judged on no rubric: before those of an earlier one
	const onEarlierRubric = listOf({
		...tried,
		versions: tried.versions.map((each) =>
			each.original ? each : { ...each, earlierQuestions: true as const },
		),
	});
	expect(textOf(onEarlierRubric)).toMatch(
		/1 stopped.*v3.*On an earlier rubric.*v4.*v2.*Compared with/,
	);
	// the first one stopped: the original alone, and it
	const first = listOf({
		...tried,
		versions: [versionNamed("original")],
		stoppedEarly: [{ ...stopped, name: "v1" }],
		nextToCome: "v2",
	});
	expect(textOf(first)).toMatch(/v2 one change.*1 stopped.*v1.*original/);
});

test("what confirming a version came to, in three words; can't tell says that it is the confirmation's, beside the result", () => {
	const rowOf = (kind: "confirmed" | "not confirmed" | "can't tell") =>
		textOf(
			rowsOf(
				listOf({
					...experiment,
					versions: [
						...experiment.versions,
						versionNamed("v9", { decided: { kind, reason: "kind: score +4" } }),
					],
				}),
			)[1] ?? "",
		);
	expect(rowOf("confirmed")).toContain("v9 confirmed");
	expect(rowOf("not confirmed")).toContain("v9 not confirmed");
	expect(rowOf("can't tell")).toContain("v9 confirmation: can&#x27;t tell");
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
		"Is the reply warmer? write → send 2 versions 6 cases $0.42 Rubric",
	);
	expect(html).not.toContain("Which reads warmer?<");
	// how many cases there are is read, not pressed: they stand on this screen (runs-cases-waves#D24)
	expect(html).toContain("<span>6 cases</span>");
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
	expect(textOf(html)).toStartWith("rubric 1 in force Criterion Asks");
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
	// on how many a version ran its own row says
	expect(headOf({ cases: 9, recorded: 10 })).toContain("2 versions 10 cases");
	// another experiment took its place: nothing is at work, as before
	expect(headOf({ phase: "ended", ended: "stopped" })).toBe(headOf({}));
	expect(headOf({ phase: "ended", ended: "finished" })).toContain(
		"Is the reply warmer? finished",
	);
});

test("what a version is read against: the original first, another version, its confirmation last; an older one only when it is the one shown; the list of them has the older ones too, said to be by an earlier rubric", () => {
	const sides = (version: string, shown: number) =>
		sidesOf(experiment, version, shown).map(({ n }) => n);
	expect(sides("v3", 3)).toEqual([3, 4, 5]);
	expect(sides("v2", 6)).toEqual([6]);
	expect(sides("v2", 2)).toEqual([6, 2]);
	const list = renderToStaticMarkup(
		<ComparisonsGrid
			experiment={experiment}
			against="original"
			sides={comparisonsOf(experiment, "v2")}
			shown={6}
			onComparison={() => {}}
		/>,
	);
	expect(
		[...list.matchAll(/comparison-(\d)"/g)].map(([, n]) => Number(n)),
	).toEqual([6, 2]);
	expect(textOf(list)).toMatch(/original ▲ ▼/);
	expect(textOf(list).match(/earlier rubric/g)).toHaveLength(1);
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
	for (const caveat of ["tried", "by chance", "not tried", "Replayed with"]) {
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

test("confirmed again: the new final check is the last side, the earlier one says when it was judged", () => {
	const versions = experiment.versions.map((each) =>
		each.name === "v3" ? { ...each, confirming: {} } : each,
	);
	expect(textOf(panelOf({}, { versions }))).toMatch(
		/against original v2 original · confirmation · \d[^·]* original · confirmation Code/,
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
									unit: "replays judged",
									words: "judging v3 · 3 of 8 replays judged",
								},
							}
						: each,
				),
			},
		),
	);
	// T50: the five stages named at its head, the one under way with its count, and its words under them
	expect(said).toContain("judging 3 of 8 replays judged");
	// W-15: a round still judging says when it started, never judged yet
	expect(said).toContain("started 18 Dec, 11:00");
	expect(said).not.toContain("judged 18 Dec");
	expect(said).toContain("judging · 3 of 8 replays judged");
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

test("while one criterion is answered before another no head and no row says a count, but the result pointed at; the heads once all agree (D38)", () => {
	const rowsAt = (
		first: [replays: number, cases: number],
		second: [replays: number, cases: number],
	) =>
		gridOf(
			[tone, length].map((each, at) => {
				const [count, cases] = at ? second : first;
				return {
					...each,
					cases,
					went: count ? { better: count, same: 0, worse: 0 } : undefined,
					...(count < 6 ? { replaysAsked: 6 } : {}),
					...(count ? {} : { standing: "not judged yet" as const }),
				};
			}),
		);
	const apart = rowsAt([6, 2], [0, 0]);
	expect(textOf(apart)).toStartWith("Criterion By Result");
	expect(textOf(apart)).not.toMatch(/\d (replays|cases)/);
	expect(apart).toContain('title="0 of 6 replays, on 0 of 3 cases"');
	const whole = textOf(rowsAt([6, 2], [6, 2]));
	expect(whole).toStartWith("Criterion 6 replays By");
	expect(whole).toContain("Confidence interval on 2 of 3 cases 1 tone judge");
	expect(whole).not.toContain("of 6 replays");
});

test("the results: one word a question in colour once settled, its score, its interval; what must not get worse apart", () => {
	const three = { cases: 3, went: { better: 0, same: 1, worse: 2 } };
	const html = gridOf([
		{ ...tone, cases: 3 },
		{ ...length, ...three },
	]);
	expect(textOf(html)).toBe(
		"Criterion 3 replays By Result Worse Same Better Score Confidence interval on 3 of 3 cases 1 tone judge ▲ better 2 0 1 +66 Must not get worse 2 length check ▼ worse 2 1 0 −50",
	);
	expect(
		(
			[
				{ standing: "no clear difference" },
				{ standing: "nothing to read" },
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

test("judged cases taken out of the list are said by name over the verdict, and on its word in the list", () => {
	const names = ["third-late-parcel", "gift-wrap"];
	const said =
		"2 judged cases taken out of the list: third-late-parcel, gift-wrap";
	const { comparison } = detail;
	if (!comparison) throw new Error("the fixture has a comparison");
	const html = renderToStaticMarkup(
		<Opened
			read={{
				...detail,
				comparison: { ...comparison, judgedTakenOut: names },
			}}
		/>,
	);
	expect(html.indexOf(said)).toBeGreaterThan(html.indexOf("StageSteps"));
	expect(html.indexOf(said)).toBeLessThan(html.indexOf("CriterionGrid"));
	expect(renderToStaticMarkup(<Opened read={detail} />)).not.toContain(
		"taken out",
	);
	const taken = {
		...experiment,
		versions: experiment.versions.map((each) =>
			each.original ? each : { ...each, judgedTakenOut: names },
		),
	};
	expect(
		renderToStaticMarkup(
			<VersionList experiment={taken} onPlace={() => {}} onShown={() => {}} />,
		),
	).toContain(said);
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
			{
				asks: "Is its title right?",
				grader: "yes or no",
				reader: "./readers/title.mjs",
			},
			{ asks: "words 10-45", check: "words 10-45", grader: "programmatic" },
			{ asks: "./c.mjs 30", check: "./c.mjs 30", grader: "programmatic" },
		].map((each) => {
			const asked = each as CriterionAsked;
			return [questionWordsOf(asked), answeredWordsOf(asked)];
		}),
	).toEqual([
		["Which would you rather receive?", "Judges compare two replays"],
		[
			"Is its title right?",
			"Judges answer yes or no, reading what title.mjs gives",
		],
		["10 to 45 words", "Checked by a script"],
		// the project's own, by its file and the limits it is given
		[undefined, "Checked by c.mjs · 30"],
	]);
});

test("a criterion that must not get worse and never changed reads same, as any other, in ink, its mark in grey, what could still hide in its tooltip", () => {
	const kept: CriterionVerdict = {
		...tone,
		reading: "facts",
		n: 12,
		cases: 12,
		moved: { up: 0, down: 0 },
		winRate: { value: 0.5, low: 0.4, high: 0.6 },
		standing: "no clear difference",
		went: { better: 0, same: 36, worse: 0 },
		guardrail: true,
	};
	const wary: CriterionVerdict = {
		...kept,
		reading: "kind",
		moved: { up: 0, down: 2 },
		went: { better: 0, same: 34, worse: 2 },
		guardrail: true,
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
		/<span title="0 of 12 cases got worse; the true loss could be up to 3[^"]*"><span class="xp-mute">= <\/span>same</,
	);
	expect(html).toMatch(
		/<span title="2 of 12 cases got worse; the true loss could be up to 5[^"]*"><span class="xp-mute">~ <\/span>can&#x27;t tell</,
	);
	expect(readsAs(kept)).toBe("Same: no replay went better or worse.");
	expect(toldOf(kept)).toBe(
		"facts: same. Score 0, confidence interval −20 to +20.",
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
	const widest = "~ can&#x27;t tell";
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

test("the one that decides is the rubric's first to improve, graded or not: number 1 of the table, the one the list is told by", () => {
	const graded = {
		...tone,
		reading: "facts",
		name: "facts",
		grader: "single" as const,
	};
	const asked = [graded, tone, length].map((each) => ({
		...each,
		name: each.reading,
	}));
	expect(
		groupsOf(asked, { workOn: "agent/write" }).map(({ name, rows }) => [
			name,
			rows.map(({ reading }) => reading),
		]),
	).toEqual([
		["Graded 1 to 5", ["facts"]],
		["To improve", ["tone"]],
		["Must not get worse", ["length"]],
	]);
	// not graded, it stays before the graded ones
	expect(
		groupsOf([tone, graded], { workOn: "agent/write" }).map(({ name }) => name),
	).toEqual(["To improve", "Graded 1 to 5"]);
});

test("a number counts replays, at any number of cases, and opens the cases that have such a one; a zero opens nothing; the one shown is pressed", () => {
	const html = gridOf([few, { ...length, went: undefined }]);
	expect(html).toContain('aria-label="tone: 8 better"');
	expect(html).toContain('aria-label="tone: 1 same"');
	expect(
		gridOf([{ ...few, went: { better: 8, same: 0, worse: 1 } }]),
	).toContain('<span class="xp-zero">0</span>');
	const worse = { replayWent: "worse", on: "tone" } as const;
	expect(gridOf([few], worse)).toMatch(
		/aria-pressed="true" aria-label="tone: 1 worse"/,
	);
	const kept = (filter: CaseFilter, held = cases) =>
		pairsKept(filter, detail.pairs, held).map((each) => each.case);
	// c1 all better, c2 all worse, c3 a quarter
	expect(kept({ replayWent: "better", on: "tone" })).toEqual(["c1"]);
	expect(kept(worse)).toEqual(["c2", "c3"]);
	expect(kept({ replayWent: "same", on: "tone" })).toEqual([]);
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

test("a graded criterion says each version's own grade, and slightly or clearly by the gap once settled", () => {
	const graded = (
		a: number,
		b: number,
		more: Partial<CriterionVerdict> = {},
	) => ({
		...tone,
		grader: "single" as const,
		winRate: undefined,
		difference: { value: b - a, low: 0.1, high: 1.5 },
		sides: { a, b },
		...more,
	});
	const read = (verdict: CriterionVerdict) => {
		const { a, b, change, word } = gradesOf(verdict) ?? {};
		return [a, b, change, word];
	};
	expect(read(graded(2.3, 3.1))).toEqual([
		"2.30",
		"3.10",
		"+0.80",
		"clearly better",
	]);
	// a gain of 0.19 is never told as 0.1
	expect(read(graded(3.1538, 3.3462))).toEqual([
		"3.15",
		"3.35",
		"+0.20",
		"slightly better",
	]);
	expect(read(graded(4.04, 4.33))[3]).toBe("slightly better");
	expect(read(graded(3.1, 2.6, { standing: "worse" }))[3]).toBe(
		"clearly worse",
	);
	// not settled: its word alone, whatever the gap
	expect(read(graded(2.3, 3.1, { standing: "no clear difference" }))[3]).toBe(
		"can't tell",
	);
	expect(gradesOf(tone)).toBeUndefined();
	// in a part of its own, on its own scale; its columns are the others', its score the change of its grade
	const grid = gridOf([
		tone,
		graded(2.3, 3.1, {
			reading: "warmth",
			went: { worse: 1, same: 2, better: 5 },
		}),
	]);
	expect(textOf(grid)).toMatch(
		/Graded 1 to 5 1 2 3 4 5 2 warmth (8 replays )?judge ▲ clearly better 1 2 5 \+0\.8/,
	);
	expect(grid).toContain('title="Graded 2.30 of 5 in ');
	expect(grid).toContain('data-component="GradePlot"');
	expect(textOf(gridOf([tone]))).not.toContain("Graded");
});

test("the interval is read as the record says, never from the bar alone", () => {
	const told = (more: Partial<CriterionVerdict>) =>
		readsAs({ ...tone, ...more });
	const touching = { value: 0.5, low: 0.3, high: 0.7 };
	expect(told({})).toBe("Better: the interval's low end is above 0.");
	expect(told({ winRate: touching, standing: "no clear difference" })).toBe(
		"Can't tell: the interval reaches across 0.",
	);
	// the same of one that must not get worse, however many cases went down
	expect(
		told({
			winRate: touching,
			standing: "no clear difference",
			guardrail: true,
			moved: { up: 0, down: 6 },
		}),
	).toBe("Can't tell: the interval reaches across 0.");
	expect(toldOf(tone)).toBe(
		"tone: better. Score +66, confidence interval +8 to +100.",
	);
});

test("an interval pointed at: whose it is, its result, the noise band, why it reads so, how the cases went", () => {
	const tipOf = (more: Partial<CriterionVerdict>, a = "original") =>
		textOf(
			renderToStaticMarkup(
				<IntervalTip
					verdict={{ ...tone, ...more }}
					cases={cases}
					a={a}
					b="v3"
				/>,
			),
		);
	expect(tipOf({ spread: { low: 0.4, high: 0.6 } })).toBe(
		"tone · v3 against the original result +66 better confidence interval +8 to +100 [ ] noise band −20 to +20 Between the two marks: how far the original moves against itself on these cases, by chance alone. reads Better: the interval&#x27;s low end is above 0. cases 1 worse · 1 same · 0 better, of 2",
	);
	expect(tipOf({}, "v1")).toStartWith("tone · v3 against v1");
	// one no narrower than so few cases can make it says so: several rows then have the same numbers
	expect(tipOf({})).not.toContain("narrowest");
	expect(
		tipOf({
			n: 8,
			cases: 10,
			winRate: { value: 0.5, low: 0.35, high: 0.65, isNarrowest: true },
		}),
	).toContain(
		"confidence interval −30 to +30 The narrowest that 10 cases from 8 threads allow, not measured: they differed less than this. More cases narrow it.",
	);
});

test("under six cases: its result, its replays, its score and its interval; on one case its point, the bar over the whole scale", () => {
	expect(textOf(gridOf([few]))).toBe(
		"Criterion 10 replays By Result Worse Same Better Score Confidence interval on 3 of 3 cases 1 tone judge ~ can&#x27;t tell 1 1 8 +60",
	);
	const one = gridOf([
		{ ...few, n: 1, cases: 1, winRate: { value: 0.8, low: 0, high: 1 } },
	]);
	expect(textOf(one)).toContain("on 1 of 3 cases 1 tone");
	expect(textOf(one)).toEndWith("+60");
	expect(one).toContain('class="cut-low cut-high" style="left:0%;width:100%"');
	expect(one).toMatch(/<b style="--at:80%"/);
});

test("who answers a question: a judge or a check, how in its tooltip", () => {
	const html = gridOf([tone, length]);
	expect(html).toContain(
		'<span class="answered-by" title="Judges compare two replays">judge</span>',
	);
	expect(html).toContain(
		'<span class="answered-by" title="Checked by a script">check</span>',
	);
});

test("no verdict on a question: not judged, and why in its tooltip", () => {
	const html = gridOf([
		{ ...tone, noVerdict: "its reader found nothing in any output of v3" },
	]);
	expect(textOf(html)).toContain("tone judge · not judged");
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
			everyCase={[]}
			pairs={detail.pairs}
			cases={held}
			threads={2}
			disputed={disputed}
			a="original"
			b="v3"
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

test("a picked case is marked, counted as any other", () => {
	const one = casesOf(["c3"]);
	expect(textOf(one)).toContain("3 cases");
	expect(textOf(one)).toMatch(/c3 ± picked/);
	expect(one.match(/>picked</g)).toHaveLength(1);
	// what it means is told on it, by the keyboard too
	expect(one).toContain('type="button">picked</button>');
	expect(casesOf([])).not.toContain("picked");
});

test("the original opened: the app as it is, its four steps, its own answers with no result, its cases with its replays", () => {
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
		"original your app when this started · origina × Against itself: gives the noise band , and how often each criterion holds. judged",
	);
	expect(said).toMatch(
		/judged 18 Dec, 11:00 your app not seen yet cases 6 with a run original replays done/,
	);
	// a version is there: none is to come
	expect(said).not.toMatch(/confirmation|better|one change/);
	expect(said).toMatch(
		/Criterion By The original Confidence interval 1 tone judge Must not get worse 2 length check/,
	);
	// no pair of its replays judged: no question named over its cases, no difference
	expect(said).not.toContain("its replays");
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
		stage: {
			at: 3,
			words: "judging v2 · 0 of 60 replays judged",
			done: 0,
			of: 60,
		},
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

test("V1-4: a page left open on a result moves to the new wave's once it is judged, the pair open still open", () => {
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
	expect(placeRead(after, pair)).toEqual({ ...pair, comparison: 6 });
});
