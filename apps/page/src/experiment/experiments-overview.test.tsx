// The Experiments overview (node-replay T10): no experiment, a draft alone, a running one with its spend against its
// mandate and the project's cap; comparisons as chips and lines; the time axis drawing close comparisons as one.
import { expect, test } from "bun:test";
import type {
	ExperimentsOverview,
	InstanceState,
	OverviewComparison,
	OverviewVerdict,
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
	guardrail: value < 0 ? "breached" : "held",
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
	judged: true,
	verdicts,
	...more,
});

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
					comparisons: [
						comparison(
							3,
							"2026-12-18T10:00:00.000Z",
							[tone(0.72, "better"), clear(-1.5)],
							{ kept: { reason: "warmer, nothing lost", at: "x" } },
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

test("figures: marks by standing, a win rate in percent, a difference signed; lines oldest first; close comparisons one dot", () => {
	expect(verdictMarkOf(tone(0.72, "better"))).toEqual({
		mark: "▲",
		tone: "ok",
	});
	expect(verdictMarkOf(clear(-1.5)).tone).toBe("err");
	expect(verdictMarkOf(tone(0.5, "too few cases")).mark).toBe("=");
	expect(verdictFigureOf(tone(0.72, "better"))).toBe("72 %");
	expect(verdictFigureOf(clear(0.4))).toBe("+0.4");
	const [node] = running.nodes;
	if (!node) throw new Error("no node");
	const [line] = criterionLinesOf(node);
	expect(line?.criterion).toBe("tone");
	expect(line?.verdicts.map((each) => each.winRate?.value)).toEqual([
		0.4, 0.5, 0.72,
	]);
	expect(linePointsOf(line?.verdicts ?? []).split(" ")).toHaveLength(3);
	const dots = axisDotsOf(node, axisSpanOf(running));
	expect(dots).toHaveLength(2);
	expect(dots[1]?.comparisons.map((each) => each.n)).toEqual([2, 3]);
	expect(dots[1]?.breached).toBe(true);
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
						comparisons: [],
					},
					{
						n: 2,
						address: "exp:2",
						question: "Warmer?",
						phase: "running",
						opened: "2026-12-17T10:00:00.000Z",
						spent: 0.02,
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
