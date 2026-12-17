// A self-check judged by single graders only (exp:24 compare:52): the page shows its criteria and their guardrails, as
// the CLI does, not the consistency alone.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ComparisonPane } from "./comparison-pane";

const evidence = (criterion: string, guardrail?: "held") => ({
	criterion,
	grader: "single" as const,
	wins: 6,
	ties: 8,
	losses: 6,
	cases: 20,
	winRate: 0.5,
	ci95: [0.3, 0.7] as [number, number],
	...(guardrail ? { guardrail } : {}),
	trust: "not calibrated" as const,
});

test("a self-check of single graders shows each criterion and its guardrail, not only its consistency", () => {
	const comparison = {
		n: 52,
		a: "original",
		b: "original",
		kind: "selfCheck",
		rubric: 5,
		judges: { done: 15, of: 15 },
		numbers: {
			consistency: { count: 13, of: 20 },
			evidence: [evidence("no BS", "held"), evidence("tense")],
			evidenceLine: "same on no BS, tense · guardrails held",
			criteria: [],
		},
	};
	const held = {
		experiment: { id: "exp:24" },
		comparisons: [comparison],
		versions: [],
		rubrics: [],
		decisions: [],
	};
	const html = renderToStaticMarkup(
		<ComparisonPane
			held={held as never}
			comparison={comparison as never}
			checks={[]}
		/>,
	);
	expect(html).toContain("self-check");
	expect(html).toContain("no BS");
	expect(html).toContain("tense");
});
