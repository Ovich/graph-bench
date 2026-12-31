// What nobody but the person can give before a first version (runs-cases-waves#D36): a budget for the original's replays,
// or the yes to keep the app's calls whole; and the line that follows there, the page's step and the commands' the same.
import { REPLAYS, type YourTurn } from "@graph-bench/contracts";
import { Capture } from "../capture";
import { Cases } from "../cases";
import { CAP_LINE, Cost, spendingOf } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import type { VerbContext } from "../lib/verb-handler";
import { type ExperimentRecord, Records } from "../records";
import { type Estimate, Replay } from "../replay";
import { caseLine } from "./case-naming";
import { casesThere, noRunText } from "./cases-listed";
import { originalIn, samplesOf } from "./experiment-state";
import { finalStepOf } from "./final-step";
import { Halts } from "./halts";
import { toPayFor } from "./replays";
import { casesDrawn, wantedOf } from "./waves";
import { Work } from "./work";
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

export function yourTurnOf(
	records: Records,
	experiment: ExperimentRecord,
): YourTurn | undefined {
	if (
		experiment.ended ||
		experiment.setup.versions.length > 1 ||
		Work.isUnderway(records)
	)
		return undefined;
	return records.keptUntilChanged(
		`your turn on exp:${experiment.n}`,
		() => turnNow(records, experiment),
		// the budget and the prices stand in the project's file, which no write of the records tells; a day ends with none
		() =>
			[
				records.changeMark(),
				Cost.pricesStamp(records.project.folder),
				records.today().startedAt,
			].join("\n"),
	);
}

function turnNow(
	records: Records,
	experiment: ExperimentRecord,
): YourTurn | undefined {
	const { setup } = experiment;
	const { workOn } = setup.file.read;
	const original = originalIn(records, experiment);
	const asked = wantedOf(setup, original);
	const { order, left: empty } = casesThere(records, experiment, original);
	// the runs that fill the list come first
	if (!asked.size && order.length && empty.length) return undefined;
	// with no run to replay there is nothing to pay for: capture comes first
	if (!asked.size && !order.length)
		return workOn.step &&
			records.runs.stepCallsOf(workOn.graph).callsUnkept &&
			Capture.isOffFor(records, workOn.graph)
			? { kind: "capture" }
			: undefined;
	const left = spendingOf(records)?.left;
	const isRefused = isRefusedByBudget(records, experiment);
	// nothing asked yet, the agent takes as many cases as the budget holds: one spent whole, or a line it refused, needs the
	// person
	if (!asked.size && left && !isRefused) return undefined;
	// a line refused leaves nothing of what it asked: more on any of the cases there
	const wanted =
		asked.size && !isRefused
			? asked
			: new Map([...order.map((name) => [name, REPLAYS] as const), ...asked]);
	const { cases, dollars } = toPayFor(
		records,
		{
			n: experiment.n,
			cases: Cases.named(records, experiment.n, [...wanted.keys()]),
			versions: [original],
			replaysOf: (_, name) => wanted.get(name) ?? 0,
			...throughOf(experiment),
		},
		{ estimate: (found) => estimateOf(records, experiment, found) },
	);
	if (!cases || dollars === 0) return undefined;
	if (left && !isRefused && (dollars === undefined || dollars <= left))
		return undefined;
	return {
		kind: "budget",
		cases,
		...(dollars === undefined ? {} : { dollars }),
		...(left === undefined ? {} : { isSpent: true as const }),
	};
}

/** Its last line stopped for want of a budget, and none was given since. */
function isRefusedByBudget(
	records: Records,
	{ opened }: ExperimentRecord,
): boolean {
	const halt = Halts.last(records);
	return (
		halt !== undefined &&
		halt.at >= opened &&
		Halts.waitsForBudget(records, halt)
	);
}

const throughOf = ({ setup }: ExperimentRecord): { through?: string } => {
	const through = finalStepOf(setup.file.read);
	return through ? { through } : {};
};

/** What a recorded case's calls cost never changes but with the prices: read once. */
function estimateOf(
	records: Records,
	experiment: ExperimentRecord,
	found: Parameters<typeof Replay.estimate>[1],
): Estimate {
	const { through } = throughOf(experiment);
	const held = Records.memoryOf(
		records,
		"what a replay of a case costs",
		() => new Map<string, Estimate>(),
	);
	const key = [
		Cost.pricesStamp(records.project.folder),
		experiment.n,
		found.name,
		found.sourceRun,
	].join("\n");
	const known = held.get(key) ?? Replay.estimate(records, found, through);
	held.set(key, known);
	return known;
}
