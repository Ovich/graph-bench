// The results' columns by the room there is: the "≠" (against the version it was built on) is never cut and has a column
// only where there is another version to stand beside; the interval's column takes what is left.
import { expect, test } from "bun:test";
import type { ComparisonDetail } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import type { CaseChoice } from "./case-list";
import { CriterionGrid, criterionColumnsOf } from "./criterion-grid";
import { detail, length, tone } from "./experiment.fixture";

const choice = {
	filter: { all: true },
	order: { by: { name: true }, lowestFirst: true },
	onFilter: () => {},
} as unknown as CaseChoice;
const beside = {
	...detail,
	comparison: {
		...detail.comparison,
		beside: { version: "v2", n: 4, verdicts: [tone, length] },
	},
} as ComparisonDetail;
const props = { detail: beside, choice, onShow: () => {}, onBeside: () => {} };
/** The "≠" button's width (`.xp button.xp-beside`) and a mark cell's padding on each side (`.dg-row > .dg-mark`). */
const BESIDE_BUTTON = 18;
const MARK_PADDING = 5;
const keysOf = (
	of: typeof props,
	form: Parameters<typeof criterionColumnsOf>[1],
) => criterionColumnsOf(of, form).map(({ key }) => key);

test('D2-9: the "≠" has the room of its button and the mark cell\'s padding, and no column where nothing stands beside', () => {
	for (const form of ["whole", "uncounted"] as const) {
		const column = criterionColumnsOf(props, form).find(
			({ key }) => key === "beside",
		);
		expect(column?.holds).toBe("mark");
		expect(column?.width).toBeGreaterThanOrEqual(
			BESIDE_BUTTON + 2 * MARK_PADDING,
		);
		expect(
			keysOf({ ...props, detail: detail as ComparisonDetail }, form),
		).not.toContain("beside");
	}
});

test("with less room the columns come closer and who answers goes; with the least the counts and the score go, the interval and its head stay and take what is left", () => {
	expect(keysOf(props, "drawn in")).toEqual(keysOf(props, "whole"));
	// who answers is in the name's tooltip too: it goes first
	expect(keysOf(props, "close")).toEqual(
		keysOf(props, "whole").filter((key) => key !== "by"),
	);
	expect(keysOf(props, "uncounted").length).toBeLessThan(
		keysOf(props, "whole").length,
	);
	for (const form of ["whole", "uncounted"] as const) {
		const interval = criterionColumnsOf(props, form).find(
			({ key }) => key === "interval",
		);
		expect(interval?.fills).toBe(true);
		expect(interval?.head).toBeDefined();
	}
});

test("a question by its name, never a number; the first alone at the top, what must not get worse in a band; a guard's word in ink", () => {
	const html = renderToStaticMarkup(<CriterionGrid {...props} />);
	expect(html).not.toContain("criterion-n");
	expect(html).not.toContain("To improve");
	expect(html).toContain("Must not get worse");
	expect(html).toMatch(/class="term[^"]*"[^>]*>Confidence interval</);
});

test("a question not judged has its noise band's two marks, no interval and no words", () => {
	const unjudged = {
		...detail,
		comparison: {
			...detail.comparison,
			verdicts: [
				tone,
				{
					...length,
					difference: undefined,
					standing: "not judged yet",
					spread: { low: -0.1, high: 0.1 },
				},
			],
		},
	} as ComparisonDetail;
	const html = renderToStaticMarkup(
		<CriterionGrid {...props} detail={unjudged} />,
	);
	const row = html.split('data-line="length"')[1] ?? "";
	expect(row).toContain("not judged");
	expect(row).toContain('data-component="NoiseBand"');
	expect(row).toMatch(/data-room="−100 to \+100"><\/span>/);
	expect(row).not.toContain("<b ");
	expect(row).toMatch(/<span class="xp-mute">· <\/span>not judged/);
	// worse, same, better and the score: to come, never an empty cell nor a 0
	expect(row.match(/title="Not judged yet">–</g)).toHaveLength(4);
	expect(html.split('data-line="length"')[0]).not.toContain(">–<");
	expect(
		renderToStaticMarkup(
			<CriterionGrid {...props} detail={unjudged} isJudging />,
		),
	).toMatch(/<span class="xp-mute">· <\/span>judging/);
});

test("at the scale's end the interval and the noise band each say they reach it, the band before: the line stops short of its bracket", () => {
	const wide = {
		...tone,
		winRate: { value: 0.5, low: 0, high: 1 },
		spread: { low: 0, high: 1 },
	};
	const html = renderToStaticMarkup(
		<CriterionGrid
			{...props}
			detail={
				{
					...detail,
					comparison: { ...detail.comparison, verdicts: [wide] },
				} as ComparisonDetail
			}
		/>,
	);
	expect(html).toMatch(
		/<s [^>]*class="at-low at-high".*?<i class="cut-low cut-high"/,
	);
});

test("nothing judged: every question has its axis from the start, the one to improve too, and no words", () => {
	const none = { deltas: [], standing: "not judged yet" as const };
	const html = renderToStaticMarkup(
		<CriterionGrid
			{...props}
			detail={
				{
					...detail,
					conversations: 8,
					comparison: {
						...detail.comparison,
						verdicts: [
							{ ...tone, ...none, n: 0, winRate: undefined },
							{ ...length, ...none, n: 0, difference: undefined },
						],
					},
				} as ComparisonDetail
			}
		/>,
	);
	const [, main = "", guard = ""] = html.split('data-line="');
	expect(main.replace(/<[^>]*>/g, "")).toContain("not judged");
	expect(main).toContain("IntervalPlot");
	expect(guard).toContain("IntervalPlot");
});
