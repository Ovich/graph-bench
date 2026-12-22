// T14, T51: a result inside the original's own spread is not yet sure, with that spread, never better, worse or same.
import { expect, test } from "bun:test";
import type { OverviewVerdict } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { resultOf } from "./verdict-figures";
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

test("inside the A/A spread: not yet sure, and the spread in the score unit (T51)", () => {
	const html = renderToStaticMarkup(<VerdictLine verdicts={[aim]} />);
	expect(html).toContain(
		"6 of 8 cases better on says-when, not yet sure (the original alone varies −20 to +30)",
	);
	expect(html).not.toContain("same");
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
	);
	expect(html).toContain(
		"6 of 8 cases better on says-when, not yet sure</span>",
	);
	expect(html).toContain(">must not get worse: 1 got worse<");
	expect(html).toContain("recruiter-would-rather-receive got worse");
	expect(html).toContain("varies −20 to +30)");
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
