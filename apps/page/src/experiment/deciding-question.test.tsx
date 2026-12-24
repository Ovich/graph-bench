// F2: a version's cases go by, and show their Δ on, the question that decides, the first to improve, whatever is asked at
// the final step beside it; the guards' columns come after. Without one they stay as played, with no Δ.
import { expect, test } from "bun:test";
import type {
	ComparisonDetail,
	CriterionVerdict,
} from "@graph-bench/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { CaseList, useCaseChoice } from "./case-list";
import { detail, length, tone } from "./experiment.fixture";
import { decidingFirst, mainQuestionOf } from "./questions";

/** Two cases read on these questions, in this order: each one's own differences, case by case. */
function judgedOn(
	...asked: [verdict: CriterionVerdict, one: number, other: number][]
): ComparisonDetail {
	const { comparison } = detail;
	if (!comparison) throw new Error("the fixture is judged");
	return {
		...detail,
		comparison: { ...comparison, verdicts: asked.map(([verdict]) => verdict) },
		cases: ["c1", "c2"].map((name, at) => ({
			case: name,
			pairs: 1,
			deltas: asked.map(([{ reading }, one, other]) => ({
				reading,
				delta: at ? other : one,
			})),
			spread: { value: 0 },
			unstable: false,
		})),
		pairs: ["c1", "c2"].map((name, at) => ({
			id: `p${at + 1}`,
			case: name,
			readings: asked.map(([{ reading, grader }]) => ({
				reading,
				grader,
				a: 1,
				b: 1,
			})),
		})),
	};
}

function Cases({ of }: { of: ComparisonDetail }) {
	const read = decidingFirst(of);
	const mainQuestion = mainQuestionOf(read);
	return (
		<CaseList
			pairs={read.pairs}
			cases={read.cases}
			threads={2}
			disputed={[]}
			a="original"
			b="v1"
			unanswered="with the judges"
			questions={new Map()}
			mainQuestion={mainQuestion}
			choice={useCaseChoice("v1", read.pairs, read.cases, mainQuestion)}
			onPair={() => {}}
		/>
	);
}

const seenIn = (of: ComparisonDetail) => {
	const html = renderToStaticMarkup(<Cases of={of} />);
	const all = (pattern: RegExp) =>
		[...html.matchAll(pattern)].map(([, each]) => each);
	return {
		columns: all(/data-criterion="([^"]+)"/g),
		cases: all(/data-case="(c\d)"/g),
		deltas: all(/>Δ ([+−\d.]+)</g),
	};
};

const answersSeen: CriterionVerdict = {
	...length,
	reading: "seen",
	nodes: ["send"],
};

test("a guard at the final step beside a question to improve: that question's column first, its Δ, its order", () => {
	expect(seenIn(judgedOn([answersSeen, 0, 0], [tone, 1, 0.5]))).toEqual({
		columns: ["tone", "seen"],
		cases: ["c2", "c1"],
		deltas: ["+0.50", "+1.00"],
	});
});

test("two questions to improve: the first decides, both before the guards", () => {
	const second = { ...tone, reading: "warmth" };
	expect(
		seenIn(judgedOn([length, 0, 0], [tone, 1, -1], [second, -1, 1])),
	).toEqual({
		columns: ["tone", "warmth", "length"],
		cases: ["c2", "c1"],
		deltas: ["−1.00", "+1.00"],
	});
});

test("guards alone: no Δ, the cases as played", () => {
	expect(seenIn(judgedOn([answersSeen, 1, -1], [length, 1, -1]))).toEqual({
		columns: ["seen", "length"],
		cases: ["c1", "c2"],
		deltas: [],
	});
});
