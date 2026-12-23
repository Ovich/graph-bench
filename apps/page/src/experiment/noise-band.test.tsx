// SQ10 (sequential-testing §4.0, §4.1 items 3-5): the Confidence interval with its noise band, in the criteria table and
// both lists: §4.0's values and arrowheads, the fill only with the tip, no line under `least`, the one word everywhere,
// the experiments list's rows and its Chart column.
import { expect, test } from "bun:test";
import type { CriterionVerdict, MainResult } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { fitted } from "../lib/data-grid/fitted";
import { CriterionGrid } from "./criterion-grid";
import { detail, experiment, tone } from "./experiment.fixture";
import {
	CriterionInterval,
	criterionTipOf,
	ExperimentInterval,
	intervalHeadTipOf,
	VersionInterval,
} from "./interval-graph";
import { NoiseBand } from "./noise-band";
import { experimentLineColumns, ProjectList } from "./project-list";
import { outcomeResultOf, resultOf } from "./verdict-figures";

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.replaceAll("&#x27;", "'")
		.trim();

/** A win rate whose score reads `score (low to high)` on −100…+100, unheld: §4.0's values. */
const scored = (score: number, low: number, high: number) => ({
	value: (score / 100 + 1) / 2,
	low: (low / 100 + 1) / 2,
	high: (high / 100 + 1) / 2,
});
/** §4.0's noise band, main −22 to +24, guards −8 to +8. */
const MAIN_BAND = { low: 0.39, high: 0.62 };
const GUARD_BAND = { low: -0.08, high: 0.08 };

const main = (
	more: Partial<CriterionVerdict>,
	reading = "holds-more-value",
): CriterionVerdict => ({
	...tone,
	reading,
	n: 7,
	needed: 6,
	unit: "conversation",
	spread: MAIN_BAND,
	...more,
});
const guard = (value: number, low: number, high: number): CriterionVerdict => ({
	...tone,
	reading: "facts-kept-intact",
	grader: "yes or no",
	winRate: undefined,
	difference: { value, low, high },
	spread: GUARD_BAND,
	standing: "no clear difference",
	guardrail: "no drop seen",
});

const cellOf = (verdict: CriterionVerdict, isMain = true) =>
	renderToStaticMarkup(
		<CriterionInterval
			verdict={verdict}
			isMain={isMain}
			conversations={7}
			tip={criterionTipOf(verdict, [], "original", "v2")}
			onCases={() => {}}
		/>,
	);

test("§4.0's values: C +7 to +100 with an arrowhead on the right, D −100 to −16 on the left, E −30 to +100 on the right; none within the axis", () => {
	const C = cellOf(main({ winRate: scored(60, 7, 113), standing: "better" }));
	expect(textOf(C)).toBe("+7 to +100");
	expect(C).toContain("noise-band-line past-high");
	expect(C).toContain('class="noise-band ok main"');
	const D = cellOf(
		main({ winRate: scored(-69, -122, -16), standing: "worse" }),
	);
	expect(textOf(D)).toBe("−100 to −16");
	expect(D).toContain("noise-band-line past-low");
	expect(D).toContain('class="noise-band err main"');
	// the quick look: not a verdict, its honest wide interval uncoloured
	const E = cellOf(
		main({
			winRate: scored(57, -30, 144),
			standing: "no clear difference",
			partial: true,
		}),
	);
	expect(textOf(E)).toBe("−30 to +100");
	expect(E).toContain("noise-band-line past-high");
	expect(E).toContain('class="noise-band plain main"');
	// C's guards: no loss seen 0 (−13 to +13), +2 (−12 to +15): the line inside the axis, no arrowhead
	const facts = cellOf(guard(0, -0.13, 0.13), false);
	expect(textOf(facts)).toBe("−13 to +13");
	expect(facts).not.toContain("past-");
	expect(facts).toContain('class="noise-band plain"');
	// the line stops at the axis's end, never past it: its right edge at 100 %
	expect(C).toMatch(/left:53\.5%;width:46\.5%/);
	// the noise band's two marks, at −22 and +24
	expect(C).toMatch(/noise-band-marks" style="left:39%;width:23%/);
});

test("the noise band's fill only while the mark's tip shows: no tip named at rest, the fill's one rule under the mark naming its tip", async () => {
	const C = cellOf(main({ winRate: scored(60, 7, 113), standing: "better" }));
	expect(C).not.toContain("aria-describedby");
	const sheet = await Bun.file(
		new URL("./noise-band.css", import.meta.url),
	).text();
	// each rule's selector, its comment left out, and whether it fills
	const fills = sheet
		.split("}")
		.filter((rule) => rule.includes("color-mix"))
		.map((rule) =>
			(rule.split("{")[0] ?? "").replace(/\/\*[\s\S]*?\*\//g, "").trim(),
		);
	expect(fills).toEqual([
		".noise-tip-mark[aria-describedby] .noise-band-marks",
	]);
	// at rest the two marks are brackets, never filled
	expect(/^\.noise-band-marks {[^}]*background:/m.test(sheet)).toBe(false);
});

test("under `least`: no line and no tick; the main row says too few and how many of how many are judged, a guard the axis and marks", () => {
	const few = main({
		standing: "too few cases",
		n: 3,
		winRate: scored(20, -40, 80),
	});
	const html = cellOf(few);
	expect(textOf(html)).toBe("too few conversations · 3 of 7 judged");
	expect(html).not.toContain("noise-band-line");
	const quiet = renderToStaticMarkup(
		<NoiseBand source={few} tone="plain" isTooFew />,
	);
	expect(quiet).toContain("noise-band-marks");
	expect(quiet).toContain("noise-band-axis");
	expect(quiet).not.toContain("noise-band-line");
	expect(quiet).not.toContain("noise-band-score");
	// the head's tip says so, with the bar's least
	expect(JSON.stringify(intervalHeadTipOf(6).rows)).toContain(
		"fewer conversations judged than a result needs (6): too few to tell yet",
	);
});

test("one word everywhere: the graph's tone is the Result's, the lists' the round's word", () => {
	for (const standing of [
		"better",
		"worse",
		"no clear difference",
		"tied",
	] as const) {
		const verdict = main({ standing });
		expect(cellOf(verdict)).toContain(
			`class="noise-band ${resultOf(verdict).tone} main"`,
		);
	}
	const grid = renderToStaticMarkup(
		<CriterionGrid
			detail={detail}
			choice={{
				filter: { all: true },
				order: { by: { name: true }, lowestFirst: true },
				isUnderWay: false,
				byCase: [],
				onFilter: () => {},
				onOrder: () => {},
			}}
			onShow={() => {}}
		/>,
	);
	expect(grid).toContain('data-component="NoiseBand"');
	// the head says its title alone
	expect(grid).toMatch(/>Confidence interval<\/button>/);
	for (const word of ["better", "worse", "can't tell", "not a verdict"]) {
		const listed = renderToStaticMarkup(
			<VersionInterval main={listMain({ word })} />,
		);
		expect(listed).toContain(
			`class="noise-band ${outcomeResultOf(word).tone}"`,
		);
	}
});

function listMain(more: Partial<MainResult>): MainResult {
	return {
		version: "v12",
		question: "holds-more-value",
		grader: "pairwise",
		winRate: scored(68, 20, 116),
		spread: { low: 0.4, high: 0.61 },
		n: 7,
		needed: 6,
		word: "better",
		...more,
	};
}

test("§4.0's list rows: better +20 to +100 with its arrowhead; can't tell −22 to +84; too few `~ can't tell · too few`; none, no result yet; confirmations left", () => {
	const rowText = (main: MainResult) =>
		textOf(renderToStaticMarkup(<ExperimentInterval main={main} />));
	const better = renderToStaticMarkup(
		<ExperimentInterval main={listMain({})} />,
	);
	expect(textOf(better)).toBe("+20 to +100 ▲ better");
	expect(better).toContain("past-high");
	expect(
		rowText(listMain({ word: "can't tell", winRate: scored(31, -22, 84) })),
	).toBe("−22 to +84 ~ can't tell");
	expect(rowText(listMain({ word: "can't tell", n: 3 }))).toBe(
		"~ can't tell · too few",
	);
	const listed = (more: object) =>
		textOf(
			renderToStaticMarkup(
				<ProjectList
					projects={[{ key: "", experiments: [{ ...experiment, ...more }] }]}
					rowOf={() => ({})}
				/>,
			),
		);
	expect(listed({})).toContain("v3 no result yet");
	// P6: the held-back confirmations, in show exp:N's words
	expect(listed({ main: listMain({}), confirmationsLeft: 1 })).toContain(
		"v3 +20 to +100 ▲ better ▲ tone ▼ length confirmations left: 1",
	);
	// a graded main question is scaled by its grader, as the version list scales it
	expect(
		rowText(
			listMain({
				grader: "single",
				winRate: undefined,
				difference: { value: 1, low: 0.2, high: 1.8 },
			}),
		),
	).toBe("+5 to +45 ▲ better");
});

test("the Chart column stands between Best and Results, 240 to 360; with too little room the Results go to their least first", () => {
	const columns = experimentLineColumns(Date.now());
	expect(columns.map(({ key }) => key)).toEqual([
		"question",
		"best",
		"chart",
		"results",
		"at",
		"ended",
	]);
	const chart = columns.find(({ key }) => key === "chart");
	expect([chart?.least, chart?.most]).toEqual([240, 360]);
	const results = columns.find(({ key }) => key === "results");
	// what each holds at its widest: a long question, the chart's words, graph and word
	const natural = [560, 64, 360, 480, 84, 80];
	const heads = [columns.map(() => 0)];
	const at = (room: number) => fitted(columns, natural, heads, room);
	// room for all: the Results take what is left, up to their most
	expect(at(1800)[3]).toBe(results?.most);
	// the list at 1536, beside the rail: the Results at their least while the chart keeps its room
	const tight = at(1300);
	expect(tight[3]).toBe(results?.least);
	expect(tight[2]).toBeGreaterThanOrEqual(240);
	expect(tight.reduce((sum, each) => sum + each, 0)).toBeLessThanOrEqual(1300);
});

test("§2.6: a round's wave read so far never says better or worse: under `least` too few, no line; running, not a verdict, uncoloured; stopped, can't tell", () => {
	const gridOf = (
		verdicts: CriterionVerdict[],
		roundStop?: { afterWave: number; why: "futility" },
	) =>
		renderToStaticMarkup(
			<CriterionGrid
				detail={{
					...detail,
					conversations: 7,
					comparison: { ...detail.comparison, verdicts },
				}}
				roundStop={roundStop}
				choice={{
					filter: { all: true },
					order: { by: { name: true }, lowestFirst: true },
					isUnderWay: false,
					byCase: [],
					onFilter: () => {},
					onOrder: () => {},
				}}
				onShow={() => {}}
			/>,
		);
	const wave1 = { partial: true as const, n: 3 };
	const early = gridOf([
		main({
			...wave1,
			standing: "no clear difference",
			winRate: scored(40, -10, 90),
		}),
		{ ...guard(0, -0.13, 0.13), ...wave1 },
	]);
	// the main row: too few, how many of how many; the guard reads no loss seen nowhere
	expect(textOf(early)).toContain(
		"can't tell · too few cases too few conversations · 3 of 7 judged",
	);
	expect(textOf(early)).not.toContain("no loss seen");
	expect(early).not.toContain("noise-band-line");
	const running = gridOf([
		main({
			partial: true,
			standing: "no clear difference",
			winRate: scored(57, -30, 144),
		}),
	]);
	expect(textOf(running)).toContain("· not a verdict");
	expect(running).toContain('class="noise-band plain main"');
	const stopped = gridOf(
		[
			main({
				partial: true,
				standing: "no clear difference",
				winRate: scored(10, -40, 60),
			}),
		],
		{ afterWave: 1, why: "futility" },
	);
	expect(textOf(stopped)).toContain("~ can't tell");
	expect(textOf(stopped)).not.toContain("not a verdict");
});

test("a narrow cell says too few short, `too few · 3 of 7`, over two lines at most: the row never grows mid-round", () => {
	const few = main({ standing: "too few cases", n: 3 });
	const html = renderToStaticMarkup(
		<CriterionInterval
			verdict={few}
			isMain
			isNarrow
			conversations={7}
			tip={criterionTipOf(few, [], "original", "v2")}
			onCases={() => {}}
		/>,
	);
	expect(textOf(html)).toBe("too few · 3 of 7");
});
