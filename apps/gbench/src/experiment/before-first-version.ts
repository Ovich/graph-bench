// The line that follows while an experiment has no version yet, the page's step and the commands' the same. What nobody but
// the person can give there is `reading/your-turn.ts`'s.
import { CAP_LINE } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records } from "../records";
import { caseLine } from "./case-naming";
import { casesThere, noRunText } from "./reading/cases-listed";
import { originalIn, samplesOf } from "./reading/experiment-state";
import { casesDrawn } from "./reading/waves";
import { turnNow } from "./reading/your-turn";
import { type NextVersion, nextVersionOn } from "./work-folder";

/** With no version yet and cases there: a run for each one still empty, the budget where the original waits for one, the
 * original on a few cases (the rehearsal), then on the rest, then a folder for the first version. */
export function beforeFirstVersion(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
): NextVersion {
	const { records } = context;
	const original = originalIn(records, experiment);
	const there = casesThere(records, experiment, original);
	if (!there.order.length && !there.left.length)
		return {
			line: gbenchLine("case"),
			how: "its list is empty: write each case under cases: in the file, by its name and what it should show, then this line",
		};
	const [empty] = there.left;
	if (empty && !casesDrawn(experiment.setup).length)
		return {
			line: caseLine(empty, `${experiment.setup.file.read.workOn.graph}/<run>`),
			how: `${noRunText(there)}: run each, then name its run`,
		};
	// asked by start too, itself a line at work
	if (turnNow(records, experiment)?.kind === "budget")
		return {
			line: CAP_LINE,
			how: "a replay costs money: the person says how much may be spent a day",
		};
	const replayed = new Set(
		samplesOf(records, experiment.n, original).map(({ caseName }) => caseName),
	);
	const isOnAll = there.order.every((name) => replayed.has(name));
	if (replayed.size && isOnAll) return nextVersionOn(context, original);
	if (replayed.size)
		return {
			line: gbenchLine("try", original, "--cases", "all"),
			how: `rehearsed on ${replayed.size} of ${there.order.length} cases: when nothing is left to correct in the cases, the criteria and what the judges see, the original on the rest, then the first version`,
		};
	return isWorthRehearsing(experiment, there.order.length)
		? {
				line: gbenchLine(
					"try",
					original,
					"--cases",
					String(REHEARSED.cases),
					"--replays",
					String(REHEARSED.replays),
				),
				how: `a rehearsal first, on ${REHEARSED.cases} of the ${there.order.length} cases (--cases '<name>,<name>' takes those most unlike): it tries the cases, the criteria and the judges before anything rests on them`,
			}
		: {
				line: gbenchLine("try", original, "--cases", "all"),
				how: "the original is replayed first: read its outputs before any change",
			};
}

/** What the original runs on before the rest: enough to find what is wrong with the experiment itself. */
const REHEARSED = { cases: 3, replays: 2 };

/** Programs alone decide nothing a judge could get wrong; a list as short is run whole at once. */
const isWorthRehearsing = (
	{ setup }: ExperimentRecord,
	cases: number,
): boolean =>
	cases > REHEARSED.cases &&
	(!setup.rubric.criteria.length ||
		setup.rubric.criteria.some(({ grader }) => grader !== "programmatic"));
