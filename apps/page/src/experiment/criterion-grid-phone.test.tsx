// At a phone's width (≤ 640 px, sequential-testing §4.1 item 3): Criterion · Result · Confidence interval; the main
// question's interval on a line of its own; the guards' graphs alone, folded into "must not get worse: 3 no loss seen ▾".
import { afterEach, expect, test } from "bun:test";
import type {
	ComparisonDetail,
	CriterionVerdict,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import type { CaseChoice } from "./case-list";
import {
	CriterionGrid,
	guardsFoldWordsOf,
	keepGuardsOpen,
} from "./criterion-grid";
import { detail, tone } from "./experiment.fixture";

const choice = {
	filter: { all: true },
	order: { by: { name: true }, lowestFirst: true },
	isUnderWay: false,
	byCase: [],
	onFilter: () => {},
	onOrder: () => {},
} as CaseChoice;

const guard = (reading: string): CriterionVerdict => ({
	...tone,
	reading,
	grader: "yes or no",
	winRate: undefined,
	difference: { value: 0, low: -0.13, high: 0.13 },
	standing: "no clear difference",
	guardrail: "no drop seen",
});
const verdicts = [
	tone,
	guard("facts-kept-intact"),
	guard("role-as-stated"),
	guard("no-first-person"),
];
const questions = verdicts.map(({ reading, grader, guardrail }) => ({
	name: reading,
	asks: `${reading}?`,
	grader,
	nodes: ["write"],
	...(guardrail ? { guardrail: true } : {}),
}));
const shown = {
	...detail,
	experiment: {
		...detail.experiment,
		rubric: { ...detail.experiment.rubric, criteria: questions },
	},
	comparison: { ...detail.comparison, verdicts },
} as ComparisonDetail;

/** The window this wide, as matchMedia answers it. */
function windowOf(width: number) {
	(globalThis as { matchMedia?: unknown }).matchMedia = (query: string) => ({
		matches: Number(/max-width: (\d+)px/.exec(query)?.[1]) >= width,
		addEventListener: () => {},
		removeEventListener: () => {},
	});
}
afterEach(() => {
	delete (globalThis as { matchMedia?: unknown }).matchMedia;
});

const textOf = (html: string) =>
	html
		.replace(/<[^>]*>/g, " ")
		.replaceAll(/\s+/g, " ")
		.replaceAll("&#x27;", "'")
		.trim();
const gridAt = (width: number, version = "v3") => {
	windowOf(width);
	return renderToStaticMarkup(
		<CriterionGrid
			detail={{ ...shown, b: version }}
			choice={choice}
			onShow={() => {}}
		/>,
	);
};

for (const width of [640, 390])
	test(`at ${width}: Criterion · Result · Confidence interval, the guards folded into one line saying their results`, () => {
		const html = gridAt(width);
		expect(textOf(html)).toStartWith("Criterion Result Confidence interval");
		expect(textOf(html)).not.toContain("Worse");
		expect(textOf(html)).not.toContain("Score");
		// folded: one line for the three guards, their rows not drawn
		expect(textOf(html)).toContain("must not get worse: 3 no loss seen ▾");
		expect(html).toContain('aria-expanded="false"');
		expect(html).not.toContain("role-as-stated");
		// the main question's interval on its own line
		expect(html).toContain('class="xp-results phone"');
		expect(html).toContain("interval-slot main");
	});

test("wider than a phone: every column and every guard as before, no fold", () => {
	const html = gridAt(641);
	expect(textOf(html)).toContain("Worse Same Better Score");
	expect(html).toContain("role-as-stated");
	expect(textOf(html)).not.toContain("must not get worse:");
});

test("the fold says each word its guards read, how many of each, in their order", () => {
	expect(
		guardsFoldWordsOf(["no loss seen", "can't tell", "no loss seen"]),
	).toBe("must not get worse: 2 no loss seen · 1 can't tell");
});

test("the phone sheet: the main interval across the row, the guards' words left to their tips", async () => {
	const sheet = await Bun.file(
		new URL("./experiment-page.css", import.meta.url),
	).text();
	const phone = sheet.slice(sheet.indexOf("/* SQ10 at a phone's width"));
	expect(phone).toContain("grid-column: 1 / -1");
	expect(phone).toMatch(
		/\.interval-slot:not\(\.main\) \.interval-words \{\s*display: none;/,
	);
});

test("opened, the guards' rows stand under it, ▴; kept for that version alone while others are browsed (‹ ›)", () => {
	keepGuardsOpen("1/v3", true);
	const open = gridAt(390, "v3");
	expect(textOf(open)).toContain("must not get worse: 3 no loss seen ▴");
	expect(open).toContain('aria-expanded="true"');
	expect(open).toContain("role-as-stated");
	expect(gridAt(390, "v2")).not.toContain("role-as-stated");
	expect(gridAt(390, "v3")).toContain("role-as-stated");
	keepGuardsOpen("1/v3", false);
});
