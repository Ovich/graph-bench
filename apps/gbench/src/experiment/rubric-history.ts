// The questions an experiment was judged by: each set with its number and its date, what it changed against the one before,
// none ever overwritten. The bench keeps them by itself; a comparison names its set by number.
import type {
	ExperimentState,
	HeldRubric,
	Rubric,
	RubricChange,
	RubricCriterion,
} from "@graph-bench/contracts";
import { changesTextOf } from "@graph-bench/contracts";
import { localTimeText } from "../lib/local-time";
import type { ExperimentSetup } from "../records";

/** A question in one line: what it asks, who answers it, what its grades mean. */
export const questionText = (each: RubricCriterion): string =>
	`${each.asks} (${each.grader === "programmatic" ? "check" : each.grader === "single" ? `grade: ${each.scale?.join(" / ")}` : each.grader === "pairwise" ? "compares two replays" : each.grader}${each.reader ? `, read through ${each.reader}` : ""}${each.guardrail ? ", must not worsen" : ""})`;

const linesOf = ({ criteria }: Rubric): Map<string, string> =>
	new Map(
		criteria.map((each) => [
			each.name,
			[questionText(each), each.program && `its script ${each.program}`]
				.filter(Boolean)
				.join(" · "),
		]),
	);

/** A question asked before and now: reworded, or only its reader's or its check's program changed. */
export function whatChanged(
	was: RubricCriterion | undefined,
	is: RubricCriterion,
): RubricChange["what"] {
	const words = ({ program, reader, ...rest }: RubricCriterion) => rest;
	if (!was || !Bun.deepEquals(words(was), words(is))) return "reworded";
	return is.grader === "programmatic" ? "check changed" : "reader changed";
}

/** What one set changes against the one before it, by the questions' names. */
function rubricChangesOf(
	before: Rubric | undefined,
	now: Rubric,
): RubricChange[] {
	if (!before) return [];
	const [was, is] = [linesOf(before), linesOf(now)];
	const wasAsked = new Map(before.criteria.map((each) => [each.name, each]));
	return [...new Set([...is.keys(), ...was.keys()])].flatMap((name) => {
		const change = { before: was.get(name), now: is.get(name) };
		if (change.before === change.now) return [];
		const asked = now.criteria.find((each) => each.name === name);
		const what = !change.before
			? "added"
			: !asked
				? "dropped"
				: whatChanged(wasAsked.get(name), asked);
		return [{ name, what, ...change }];
	});
}

/** Every set that held, the one in force last. */
export const rubricsOf = ({
	rubric,
	rubrics = [rubric],
}: ExperimentSetup): HeldRubric[] =>
	rubrics.map((each, at, all) => ({
		...each,
		n: at + 1,
		changes: rubricChangesOf(all[at - 1], each),
	}));

/** Each set with its date and what it changed. */
export const rubricLines = ({ rubrics }: ExperimentState): string[] =>
	rubrics.map(
		({ n, at, changes, criteria }) =>
			`rubric ${n} · ${localTimeText(at)} · ${changesTextOf(changes) || criteria.map(({ name }) => name).join(", ")}`,
	);
