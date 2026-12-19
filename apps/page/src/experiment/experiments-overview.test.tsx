// The Experiments overview (node-replay T10): no experiment, a draft alone, a running one with its spend against its
// mandate and the project's cap; comparisons as chips and lines; the time axis drawing close comparisons as one.
import { expect, test } from "bun:test";
import {
	checkWordsOf,
	type ExperimentsOverview,
	type HeldRubric,
	type InstanceState,
	type OverviewComparison,
	type OverviewExperiment,
	type OverviewVerdict,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { experimentsPlaceOf, wizardAddressOf } from "./experiment-places";
import { OverviewView } from "./experiments-overview";
import { ExperimentsInstance } from "./instance-context";
import { mandateLinesOf } from "./mandate-menu";
import {
	axisDotsOf,
	axisSpanOf,
	criterionLinesOf,
	linePointsOf,
	verdictFigureOf,
	verdictMarkOf,
} from "./overview-figures";
import { RubricLine } from "./rubric-line";
import { RubricTable } from "./rubric-table";

const tone = (value: number, standing: OverviewVerdict["standing"]) =>
	({
		criterion: "tone",
		grader: "pairwise",
		standing,
		winRate: { value, low: value - 0.2, high: value + 0.2 },
	}) satisfies OverviewVerdict;

const clear = (value: number): OverviewVerdict => ({
	criterion: "clear",
	grader: "single",
	standing: value < 0 ? "worse" : "no clear difference",
	difference: { value, low: value - 1, high: value + 1 },
	guardrail: value < 0 ? "breached" : "no drop seen",
});

const comparison = (
	n: number,
	at: string,
	verdicts: OverviewVerdict[],
	more: Partial<OverviewComparison> = {},
): OverviewComparison => ({
	n,
	at,
	a: "original",
	b: "v2",
	selfCheck: false,
	rubric: 1,
	judged: true,
	verdicts,
	...more,
});

const versions: OverviewExperiment["versions"] = [
	{ name: "original", original: true },
	{ name: "v2", original: false, kept: true },
];

const running: ExperimentsOverview = {
	nodes: [
		{
			node: "summarize",
			graph: "writer",
			experiments: [
				{
					n: 2,
					address: "exp:2",
					question: "Does the summary read better?",
					phase: "running",
					opened: "2026-12-17T09:00:00.000Z",
					budget: 5,
					spent: 1.25,
					versions,
					comparisons: [
						comparison(
							3,
							"2026-12-18T10:00:00.000Z",
							[tone(0.72, "better"), clear(-1.5)],
							{ decided: { kind: "keep", reason: "warmer, nothing lost" } },
						),
						comparison(
							2,
							"2026-12-18T09:59:00.000Z",
							[tone(0.5, "too few cases")],
							{
								judged: false,
							},
						),
						comparison(1, "2026-12-17T09:00:00.000Z", [
							tone(0.4, "no clear difference"),
						]),
					],
				},
			],
		},
	],
};

const render = (
	overview: ExperimentsOverview,
	instance?: Partial<InstanceState>,
) =>
	renderToStaticMarkup(
		<ExperimentsInstance.Provider
			value={(instance ?? null) as InstanceState | null}
		>
			<OverviewView overview={overview} onLab={() => {}} />
		</ExperimentsInstance.Provider>,
	);

test("no experiment: the overview says how the agent starts one, no chart", () => {
	const html = render({ nodes: [] });
	expect(html).toContain('data-testid="overview-empty"');
	expect(html).toContain("No experiments yet");
	// what the agent does is a tooltip, never fixed text (PO, T15)
	expect(html).toContain('title="an experiment replays');
	expect(html).not.toContain("<p");
	expect(html).not.toContain('data-component="MainChart"');
});

test("a draft alone: a line to its start wizard at its open step, and its node's cell without comparisons", () => {
	const html = render({
		draft: { n: 4, question: "Fewer foreign facts?", open: "versions" },
		nodes: [
			{
				node: "review",
				graph: "application",
				experiments: [
					{
						n: 4,
						address: "exp:4",
						question: "Fewer foreign facts?",
						phase: "draft",
						opened: "2026-12-18T10:00:00.000Z",
						spent: 0,
						versions,
						comparisons: [],
					},
				],
			},
		],
	});
	expect(html).toContain('data-testid="overview-draft"');
	expect(html).toContain("at step versions");
	expect(html).toContain("draft · start wizard");
	expect(html).not.toContain('data-component="MainChart"');
	expect(html).toContain('data-testid="node-cell-review"');
	expect(experimentsPlaceOf(wizardAddressOf(4))).toEqual({
		screen: "wizard",
		experiment: 4,
	});
	expect(experimentsPlaceOf("wizard:")).toEqual({ screen: "wizard" });
});

test("running with spend: the cell's mandate menu reads spend of budget and the project's cap; chips per criterion; kept and judging", () => {
	const html = render(running, {
		spending: {
			cap: { dollars: 20, ok: "fine, twenty", at: "x", since: "x" },
			spent: {
				total: 3.5,
				experiments: 3,
				scratch: 0.5,
				labs: 0,
				recordings: 0,
			},
			left: 16.5,
		},
	});
	expect(html).toContain('data-component="GraphStrip"');
	expect(html).toContain("writer");
	expect(html).toContain('data-component="MandateMenu"');
	expect(html).toContain("$1.25 of $5.00 mandate");
	expect(html).toContain("$3.50 of $20.00");
	expect(html).toContain("3 comparisons");
	expect(html).toContain("1 kept");
	expect(html).toContain("running");
	expect(html).toContain('class="xo-f-dec ok"');
	expect(html).toContain(">judging<");
	expect(html).toContain("v2 vs original");
	expect(html).toContain('class="xo-g ok"');
	// the guardrail broke on compare:3: its dot is red
	expect(html).toContain('class="breach');
	expect(
		mandateLinesOf({ spent: 0 }, undefined).find(
			(each) => each.label === "project cap",
		)?.value,
	).toBe("none set");
});

test("figures: marks by standing, a win rate in percent, a difference signed; close comparisons one dot", () => {
	expect(verdictMarkOf(tone(0.72, "better"))).toEqual({
		mark: "▲",
		tone: "ok",
	});
	expect(verdictMarkOf(clear(-1.5)).tone).toBe("err");
	// what isn't settled has one mark, whatever keeps it so; the same on every pair another
	expect(
		(
			[
				"no clear difference",
				"too few cases",
				"tied",
				"not judged yet",
			] as const
		).map((standing) => verdictMarkOf(tone(0.5, standing)).mark),
	).toEqual(["~", "~", "=", "·"]);
	expect(verdictFigureOf(tone(0.72, "better"))).toBe("72 %");
	expect(verdictFigureOf(clear(0.4))).toBe("+0.4");
	const [node] = running.nodes;
	if (!node) throw new Error("no node");
	const dots = axisDotsOf(node, axisSpanOf(running));
	expect(dots).toHaveLength(2);
	expect(dots[1]?.comparisons.map((each) => each.n)).toEqual([2, 3]);
	expect(dots[1]?.breached).toBe(true);
});

test("a comparison read by older rules has no mark of today", () => {
	const older = { ...tone(0.9, "better"), olderRules: true as const };
	const html = render({
		nodes: [
			{
				node: "summarize",
				graph: "writer",
				experiments: [
					{
						n: 1,
						address: "exp:1",
						question: "Warmer?",
						phase: "running",
						opened: "2026-12-18T10:00:00.000Z",
						spent: 0,
						versions,
						comparisons: [comparison(1, "2026-12-18T10:05:00.000Z", [older])],
					},
				],
			},
		],
	});
	expect(html).not.toContain("▲");
	expect(html).toContain("~");
	expect(html).not.toContain(">older rules<");
});

test("each rubric heads the comparisons it judged, with the date it holds from, one proposed apart above them all; no line joins two rubrics' figures", () => {
	const rubric = (n: number, more: Partial<HeldRubric> = {}): HeldRubric => ({
		n,
		at: "2026-12-18T10:30:00.000Z",
		criteria: [
			{ name: "tone", asks: `tone ${n}?`, grader: "pairwise", nodes: "*" },
		],
		words: `yes ${n}`,
		changes: [],
		...more,
	});
	const overview: ExperimentsOverview = {
		nodes: [
			{
				node: "summarize",
				graph: "writer",
				experiments: [
					{
						n: 1,
						address: "exp:1",
						question: "Warmer?",
						phase: "running",
						opened: "2026-12-18T10:00:00.000Z",
						spent: 0,
						rubrics: [
							rubric(1),
							rubric(2, {
								proposed: "2026-12-18T10:20:00.000Z",
								changes: [
									{ name: "tone", what: "reworded", before: "a", now: "b" },
									{ name: "length", what: "dropped", before: "c" },
								],
							}),
						],
						proposal: { ...rubric(3), words: undefined },
						versions,
						comparisons: [
							comparison(3, "2026-12-18T11:00:00.000Z", [tone(0.7, "better")], {
								rubric: 2,
							}),
							comparison(2, "2026-12-18T10:10:00.000Z", [tone(0.2, "worse")]),
							comparison(1, "2026-12-18T10:05:00.000Z", [tone(0.4, "worse")]),
						],
					},
				],
			},
		],
	};
	const html = render(overview);
	const order = [
		...html.matchAll(/data-testid="(rubric-line|comparison-row)-(\d)"/g),
	];
	expect(
		order.map(
			([, what, n]) => `${what === "rubric-line" ? "rubric" : "compare"} ${n}`,
		),
	).toEqual([
		"rubric 3",
		"rubric 2",
		"compare 3",
		"rubric 1",
		"compare 2",
		"compare 1",
	]);
	expect(html.match(/>from 18 Dec, \d\d:\d\d</g)).toHaveLength(2);
	expect(html).toContain("reworded tone, − length");
	expect(html).toContain("the agent, agreed by the person");
	expect(html.match(/>proposed</g)).toHaveLength(1);
	// the criterion keeps its name, its figures start again with the rubric
	const [node] = overview.nodes;
	const [line] = node ? criterionLinesOf(node) : [];
	expect(line?.points.map((each) => each.verdict.winRate?.value)).toEqual([
		0.7,
	]);
});

test("a criterion's trend: each version against the original on the tuning cases, in the order they joined; the figure is the kept one's, else the newest's", () => {
	const at = "2026-12-18T10:00:00.000Z";
	const of = (n: number, b: string, value: number, more = {}) =>
		comparison(n, at, [tone(value, "better")], { b, ...more });
	const experiment = (kept?: string): OverviewExperiment => ({
		n: 1,
		address: "exp:1",
		question: "Warmer?",
		phase: "running",
		opened: at,
		spent: 0,
		versions: ["original", "v2", "v3", "v4"].map((name) => ({
			name,
			original: name === "original",
			...(name === kept ? { kept: true as const } : {}),
		})),
		comparisons: [
			of(7, "v4", 0.95, { a: "v3" }),
			of(6, "v3", 0.9, {
				set: "test",
				decided: { kind: "confirmed", reason: "again" },
			}),
			of(5, "v2", 0.6),
			of(4, "v4", 0.3),
			of(3, "v3", 0.8, {
				decided: { kind: "drop", reason: "cold" },
				failsNow: ["r4", "r9"],
			}),
			of(2, "v2", 0.2),
			of(1, "original", 0.5, { selfCheck: true }),
		],
	});
	const nodeOf = (...experiments: OverviewExperiment[]) => ({
		node: "summarize",
		graph: "writer",
		experiments,
	});
	const [line] = criterionLinesOf(nodeOf(experiment("v3")));
	expect(
		line?.points.map((each) => [each.version, each.verdict.winRate?.value]),
	).toEqual([
		["v2", 0.6],
		["v3", 0.8],
		["v4", 0.3],
	]);
	expect(line?.version).toBe("v3");
	expect(linePointsOf(line?.points.map((each) => each.verdict) ?? [])).toEqual([
		"0,11.2",
		"50,7.6",
		"100,16.6",
	]);
	expect(criterionLinesOf(nodeOf(experiment()))[0]?.version).toBe("v4");
	const html = render({ nodes: [nodeOf(experiment("v3"))] });
	expect(html).toContain("<polyline");
	expect(html).toMatch(/>v3<\/span><span class="num ok"[^>]*>80 % ▲/);
	// each decision on the row it rests on, the confirmation's cases marked
	expect(html).toMatch(
		/comparison-row-6"(?:(?!<\/button>).)*>test set<(?:(?!<\/button>).)*>confirmed</,
	);
	expect(html).toMatch(
		/comparison-row-3"(?:(?!<\/button>).)*title="r4\nr9">2 fail now<(?:(?!<\/button>).)*>dropped</,
	);
	expect(html.match(/>test set</g)).toHaveLength(1);
	// one version: its figure, no line
	const alone = { ...experiment(), comparisons: [of(1, "v2", 0.6)] };
	const one = render({ nodes: [nodeOf(alone)] });
	expect(one).not.toContain("<polyline");
	expect(one).toContain("60 % ▲");
});

test("a rubric in the page's words: the check said, the node named only where the rubric reads several", () => {
	const table = (nodes: string[]) =>
		renderToStaticMarkup(
			<RubricTable
				criteria={[
					{ name: "tone", asks: "Warm?", grader: "pairwise", nodes },
					{
						name: "length",
						asks: "Short?",
						grader: "programmatic",
						nodes: "*",
						check: "words -40 --node reply",
					},
				]}
			/>,
		);
	expect(table(["reply"])).toContain("at most 40 words");
	expect(table(["reply"])).not.toMatch(/--node|Reads|>reply</);
	expect(table(["plan"])).toMatch(/Reads.*>plan<.*>reply</);
	expect(
		["10-45", "45-", "40"].map((range) => checkWordsOf(`words ${range}`)),
	).toEqual(["10 to 45 words", "at least 45 words", "at most 40 words"]);
	expect(checkWordsOf("numbers-in-sources")).toBe("numbers in sources");
});

test("an experiment with no comparison yet is a way into its setup; a replaced comparison reads superseded, never judging (GP1 GUI-15)", () => {
	const html = render({
		nodes: [
			{
				node: "summarize",
				graph: "writer",
				experiments: [
					{
						n: 5,
						address: "exp:5",
						question: "Shorter?",
						phase: "running",
						opened: "2026-12-18T10:00:00.000Z",
						spent: 0.01,
						versions,
						comparisons: [],
					},
					{
						n: 2,
						address: "exp:2",
						question: "Warmer?",
						phase: "running",
						opened: "2026-12-17T10:00:00.000Z",
						spent: 0.02,
						versions,
						comparisons: [
							comparison(2, "2026-12-18T10:00:00.000Z", [tone(0.6, "better")]),
							comparison(1, "2026-12-17T10:00:00.000Z", [], {
								judged: false,
								supersededBy: 2,
							}),
						],
					},
				],
			},
		],
	});
	expect(html).toMatch(
		/<button[^>]*data-testid="experiment-setup-5"[^>]*>no comparison yet · its setup ›</,
	);
	expect(html).toContain(">superseded<");
	expect(html).toContain('title="compare:2 replaced it');
	expect(html).not.toContain(">judging<");
});

test("GP1 GUI-18: no experiment yet: the next step in words", () => {
	const html = renderToStaticMarkup(
		<OverviewView overview={{ nodes: [] }} onLab={() => {}} />,
	);
	expect(html).toMatch(
		/data-testid="overview-next-step"[^>]*>Ask your agent to set one up\.</,
	);
});

test("a rubric line unfolds: one in force shows itself, one proposed the change against the one in force", () => {
	const held: HeldRubric = {
		n: 2,
		at: "2026-12-18T10:30:00.000Z",
		criteria: [{ name: "tone", asks: "Warm?", grader: "pairwise", nodes: "*" }],
		words: "yes, warmer",
		why: "cold replies won",
		changes: [
			{ name: "tone", what: "reworded", before: "Kind?", now: "Warm?" },
		],
	};
	const open = (rubric: HeldRubric) =>
		renderToStaticMarkup(<RubricLine rubric={rubric} isOpen />);
	const inForce = open(held);
	// one turned down while it held: only here, never a line of its own
	const no: HeldRubric = {
		...held,
		words: "no, keep it",
		why: "warm ones ran long",
		criteria: [
			{ name: "tone", asks: "Short?", grader: "pairwise", nodes: "*" },
		],
		changes: [
			{ name: "tone", what: "reworded", before: "Warm?", now: "Short?" },
		],
	};
	const told = (isOpen: boolean) =>
		renderToStaticMarkup(
			<RubricLine rubric={held} turnedDown={[no]} isOpen={isOpen} />,
		);
	expect(told(false)).not.toContain("turned down");
	expect(told(true)).toMatch(
		/turned down<.*<q>no, keep it<\/q>.*warm ones ran long.*Warm\?.*Short\?/,
	);
	expect(inForce).toContain('data-component="RubricTable"');
	expect(inForce).toContain("yes, warmer");
	expect(inForce).toContain("the person");
	expect(inForce).not.toContain("Kind?");
	const proposed = renderToStaticMarkup(
		<RubricLine
			rubric={{ ...held, words: undefined }}
			before={{
				...held,
				criteria: [
					{ name: "tone", asks: "Kind?", grader: "single", nodes: ["reply"] },
				],
			}}
			isOpen
		/>,
	);
	expect(proposed).toMatch(/LLM · single".*Kind\?.*LLM · pairwise".*Warm\?/);
	expect(proposed).toContain("Warm?");
	expect(proposed).not.toContain('data-component="RubricTable"');
});
