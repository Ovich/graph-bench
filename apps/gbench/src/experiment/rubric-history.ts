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
import type { ExperimentSetup } from "../records";

/** A question in one line: what it asks, who answers it, what its grades mean. */
export const questionText = (each: RubricCriterion): string =>
	`${each.asks} (${each.grader === "programmatic" ? "check" : each.grader === "single" ? `grade: ${each.scale?.join(" / ")}` : each.grader}${each.reader ? `, read through ${each.reader}` : ""}${each.guardrail ? ", must not worsen" : ""})`;

const linesOf = ({ criteria, judge }: Rubric): Map<string, string> =>
	new Map([
		...criteria.map((each): [string, string] => [
			each.name,
			[
				questionText(each),
				each.brief,
				each.program && `its program ${each.program}`,
			]
				.filter(Boolean)
				.join(" · "),
		]),
		...(judge ? [["judge brief", judge.text] as [string, string]] : []),
	]);

/** What one set changes against the one before it, by the questions' names. */
function rubricChangesOf(
	before: Rubric | undefined,
	now: Rubric,
): RubricChange[] {
	if (!before) return [];
	const [was, is] = [linesOf(before), linesOf(now)];
	return [...new Set([...is.keys(), ...was.keys()])].flatMap((name) => {
		const change = { before: was.get(name), now: is.get(name) };
		if (change.before === change.now) return [];
		const what = !change.before ? "added" : change.now ? "reworded" : "dropped";
		return [{ name, what, ...change }];
	});
}

/** Every set that held, the one in force last. */
export function rubricsOf({ rubrics, rubric }: ExperimentSetup): HeldRubric[] {
	return (rubrics ?? (rubric ? [rubric] : [])).map((each, at, all) => ({
		...each,
		n: at + 1,
		changes: rubricChangesOf(all[at - 1], each),
	}));
}

/** Each set with its date and what it changed. */
export const rubricLines = ({ rubrics }: ExperimentState): string[] =>
	rubrics.map(
		({ n, at, changes, criteria }) =>
			`questions ${n} · ${new Date(at).toLocaleString("sv-SE").slice(0, 16)} · ${changesTextOf(changes) || criteria.map(({ name }) => name).join(", ")}`,
	);
