// T14, T51: a result inside the original's own spread can't tell (W-8: the CLI's one word), its figure said inside that
// spread in plain words (W-9), never better, worse or same.
import { expect, test } from "bun:test";
import type { OverviewVerdict } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { noResultWordsOf, resultOf, toldOf } from "./verdict-figures";
import { VerdictLine } from "./verdict-line";

const aim: OverviewVerdict = {
	reading: "says-when",
	grader: "pairwise",
	standing: "no clear difference",
	n: 8,
	moved: { up: 6, down: 2 },
	winRate: { value: 0.6, low: 0.45, high: 0.75 },
	spread: { low: 0.4, high: 0.65 },
	withinSpread: true,
};

test("inside the A/A spread: can't tell, the CLI's word, and its figure inside the spread in plain words (T51, W-8, W-9)", () => {
	const html = renderToStaticMarkup(
		<VerdictLine verdicts={[aim]} />,
	).replaceAll("&#x27;", "'");
	expect(html).toContain(
		"6 of 8 cases better on says-when, can't tell: +20 is inside the −20 to +30 the original scores against itself",
	);
	expect(html).not.toContain("same");
	expect(html).not.toContain("not yet sure");
	expect(html).not.toContain("varies");
});

test("same only with the interval itself near no change, the band said (T51)", () => {
	const near = { ...aim, winRate: { value: 0.5, low: 0.46, high: 0.54 } };
	const html = renderToStaticMarkup(<VerdictLine verdicts={[near]} />);
	expect(html).toContain(
		"same on says-when: within ±10 of no change (−8 to +8)",
	);
});

test("in the list, brief: no spread or interval, the guards counted, the whole line on its tooltip (V2-20)", () => {
	const guard: OverviewVerdict = {
		reading: "recruiter-would-rather-receive",
		grader: "pairwise",
		standing: "worse",
		n: 8,
		moved: { up: 0, down: 8 },
		winRate: { value: 0.01, low: 0, high: 0.02 },
		guardrail: "breached",
	};
	const html = renderToStaticMarkup(
		<VerdictLine isBrief verdicts={[aim, guard]} />,
	).replaceAll("&#x27;", "'");
	expect(html).toContain("6 of 8 cases better on says-when, can't tell</span>");
	expect(html).toContain(">must not get worse: 1 got worse<");
	expect(html).toContain("recruiter-would-rather-receive got worse");
	expect(html).toContain("the −20 to +30 the original scores against itself");
});

test("T123 (V2-10): counted in conversations where they hold more cases, as the CLI counts them", () => {
	const html = renderToStaticMarkup(
		<VerdictLine
			verdicts={[{ ...aim, n: 6, cases: 11, moved: { up: 6, down: 0 } }]}
		/>,
	);
	expect(html).toContain("6 of 6 conversations better on says-when");
	expect(
		renderToStaticMarkup(<VerdictLine verdicts={[{ ...aim, cases: 8 }]} />),
	).toContain("6 of 8 cases better");
});

test("V2-30: a result that can't tell says the CLI's word, never another", () => {
	const word = resultOf({ standing: "no clear difference" }).word;
	expect(word).toBe("can't tell");
});

test("V5-4: a result on too few cases says the CLI's can't tell and its reason, in the list row and the grid", () => {
	const few: OverviewVerdict = {
		reading: "keeps-the-facts",
		grader: "pairwise",
		standing: "too few cases",
		guardrail: "not checked",
		n: 6,
		cases: 6,
		moved: { up: 0, down: 0 },
		needed: 7,
		winRate: { value: 0.5, low: 0.1, high: 0.9 },
	};
	expect(noResultWordsOf(few)).toBe("can't tell · too few cases");
	// V6-1: one no judgment reached yet says so, never a verdict word
	expect(noResultWordsOf({ ...few, standing: "not judged yet" })).toBe(
		"to judge",
	);
	expect(noResultWordsOf({ ...few, guardrail: "breached" })).toBeUndefined();
	expect(resultOf(few)).toEqual({
		word: "can't tell",
		mark: "~",
		tone: "plain",
	});
	const row = renderToStaticMarkup(<VerdictLine isBrief verdicts={[few]} />);
	expect(row).toContain(">must not get worse: 1 can&#x27;t tell<");
	expect(row).toContain(
		"keeps-the-facts: can&#x27;t tell, 0 of 6 cases up, 0 down; a result needs 7",
	);
	const aim = { ...few, guardrail: undefined };
	expect(renderToStaticMarkup(<VerdictLine verdicts={[aim]} />)).toContain(
		"can&#x27;t tell on keeps-the-facts: 0 of 6 cases up, 0 down; a result needs 7",
	);
});

test("V5-4: the guards counted in the words the grid and show say them, never `held`", () => {
	const kept: OverviewVerdict = {
		reading: "keeps-the-facts",
		grader: "pairwise",
		standing: "no clear difference",
		guardrail: "no drop seen",
		n: 8,
		moved: { up: 2, down: 0 },
	};
	expect(
		renderToStaticMarkup(<VerdictLine isBrief verdicts={[kept]} />),
	).toContain(">must not get worse: 1 no loss seen<");
	const open = {
		...kept,
		reading: "tone",
		guardrail: "drop not clear" as const,
	};
	expect(
		renderToStaticMarkup(<VerdictLine isBrief verdicts={[kept, open]} />),
	).toContain(">must not get worse: 1 no loss seen, 1 can&#x27;t tell<");
});

test("C3-2-13: outputs identical to the original's on some cases: the line says so in the CLI's words", () => {
	const same = {
		...aim,
		standing: "too few cases" as const,
		n: 6,
		cases: 6,
		moved: { up: 0, down: 0 },
		needed: 7,
		withinSpread: undefined,
		identicalCases: { count: 4, of: 6 },
	};
	const html = renderToStaticMarkup(<VerdictLine verdicts={[same]} />);
	expect(html).toContain(
		"0 of 6 cases up, 0 down; a result needs 7 · the version&#x27;s outputs are identical to the original&#x27;s on 4 of 6 cases: the change did not reach the output",
	);
	const tied = {
		...aim,
		standing: "tied" as const,
		identicalCases: { count: 8, of: 8 },
	};
	expect(renderToStaticMarkup(<VerdictLine verdicts={[tied]} />)).toContain(
		"same on says-when: the version&#x27;s outputs are identical to the original&#x27;s on 8 of 8 cases: the change did not reach the output",
	);
});

test("D3-1: every judged line's tooltip carries the original's spread against itself, in the CLI's words; the row stays brief", () => {
	const better: OverviewVerdict = {
		reading: "says-what-they-did",
		grader: "pairwise",
		standing: "better",
		n: 6,
		moved: { up: 6, down: 0 },
		winRate: { value: 1, low: 0.785, high: 1 },
		spread: { low: 0.285, high: 0.715 },
	};
	const row = renderToStaticMarkup(<VerdictLine isBrief verdicts={[better]} />);
	expect(row).toContain(
		'title="6 of 6 cases better on says-what-they-did, sure (+57 to +100) · the original against itself −43 to +43"',
	);
	expect(row).toContain(
		">6 of 6 cases better on says-what-they-did, sure</span>",
	);
	const near = {
		...better,
		standing: "no clear difference" as const,
		winRate: { value: 0.5, low: 0.46, high: 0.54 },
	};
	expect(renderToStaticMarkup(<VerdictLine verdicts={[near]} />)).toContain(
		"within ±10 of no change (−8 to +8) · the original against itself −43 to +43",
	);
	// inside the spread, its words already name it: said once
	expect(renderToStaticMarkup(<VerdictLine verdicts={[aim]} />)).not.toContain(
		"the original against itself",
	);
});

test("D4-3: the guards' tooltip says each one's spread against the original in show's words, the line itself kept short", () => {
	const kept: OverviewVerdict = {
		reading: "keeps-the-facts",
		grader: "pairwise",
		standing: "no clear difference",
		guardrail: "no drop seen",
		n: 8,
		moved: { up: 2, down: 0 },
		winRate: { value: 0.5, low: 0.3, high: 0.7 },
		spread: { low: 0.285, high: 0.715 },
		withinSpread: true,
	};
	const html = renderToStaticMarkup(
		<VerdictLine isBrief verdicts={[aim, kept]} />,
	);
	const title = /title="([^"]*)"/.exec(html)?.[1] ?? "";
	expect(title).toContain(
		"must not get worse: 1 no loss seen · keeps-the-facts: the original against itself −43 to +43, 0 inside it",
	);
	expect(html).toContain(">must not get worse: 1 no loss seen<");
});

test("D4-4: a mark on too few cases gives no score or interval, as show and the grid give none (§2.6): why it can't tell", () => {
	const few: OverviewVerdict = {
		reading: "says-when",
		grader: "pairwise",
		standing: "too few cases",
		n: 6,
		cases: 6,
		moved: { up: 0, down: 0 },
		needed: 7,
		winRate: { value: 0.5, low: 0.235, high: 0.765 },
	};
	expect(toldOf(few)).toBe(
		"says-when: can't tell, 0 of 6 cases up, 0 down; a result needs 7.",
	);
	expect(toldOf(aim)).toContain("Score +20, confidence interval");
});
