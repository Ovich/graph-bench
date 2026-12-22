// T14: a result inside the original's own spread reads the same, with that spread, never better or worse.
import { expect, test } from "bun:test";
import type { OverviewVerdict } from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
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

test("inside the A/A spread: same, and the spread in the score unit", () => {
	const html = renderToStaticMarkup(<VerdictLine verdicts={[aim]} />);
	expect(html).toContain(
		"same on says-when: within the original&#x27;s own spread (−20 to +30)",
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
		<VerdictLine
			brief={{ isBrief: true, nameOf: () => "question 1" }}
			verdicts={[aim, guard]}
		/>,
	);
	expect(html).toContain(
		"same on question 1: within the original&#x27;s own spread</span>",
	);
	expect(html).toContain(">must not get worse: 1 got worse<");
	expect(html).toContain("recruiter-would-rather-receive got worse");
	expect(html).toContain("spread (−20 to +30)");
});
