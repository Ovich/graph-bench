// What nobody but the person can give before a first version (runs-cases-waves#D36): a budget for the original's replays,
// or the yes to keep the app's calls whole. The line that follows there is `before-first-version.ts`'s.
import { REPLAYS, type YourTurn } from "@graph-bench/contracts";
import { isHookOffFor } from "../../capture/reading";
import { CasesReading } from "../../cases/reading";
import { CostReading, spendingOf } from "../../cost/reading";
import type { ExperimentRecord, RecordsReader } from "../../records/reader";
import { type Estimate, ReplayReading } from "../../replay/reading";
import { casesThere } from "./cases-listed";
import { originalIn } from "./experiment-state";
import { finalStepOf } from "./final-step";
import { HaltsReading } from "./halts";
import { keptOverRuns } from "./kept-over-runs";
import { toPayFor } from "./replays-missing";
import { wantedOf } from "./waves";
import { WorkNow } from "./work-now";

export function yourTurnOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
): YourTurn | undefined {
	if (
		experiment.ended ||
		experiment.setup.versions.length > 1 ||
		WorkNow.isUnderway(records)
	)
		return undefined;
	return records.keptUntilChanged(
		`your turn on exp:${experiment.n}`,
		() => turnNow(records, experiment),
		// the budget and the prices stand in the project's file, which no write of the records tells; a day ends with none
		() =>
			[
				records.changeMark(),
				CostReading.pricesStamp(records.project.folder),
				records.today().startedAt,
			].join("\n"),
	);
}

export function turnNow(
	records: RecordsReader,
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
			isHookOffFor(records, workOn.graph)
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
			cases: CasesReading.named(records, experiment.n, [...wanted.keys()]),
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
	records: RecordsReader,
	{ opened }: ExperimentRecord,
): boolean {
	const halt = HaltsReading.last(records);
	return (
		halt !== undefined &&
		halt.at >= opened &&
		HaltsReading.waitsForBudget(records, halt)
	);
}

const throughOf = ({ setup }: ExperimentRecord): { through?: string } => {
	const through = finalStepOf(setup.file.read);
	return through ? { through } : {};
};

/** What a recorded case's calls cost never changes but with the prices: read once. */
function estimateOf(
	records: RecordsReader,
	experiment: ExperimentRecord,
	found: Parameters<typeof ReplayReading.estimate>[1],
): Estimate {
	const { through } = throughOf(experiment);
	const held = keptOverRuns<Estimate>(records, "what a replay of a case costs");
	const key = [
		CostReading.pricesStamp(records.project.folder),
		experiment.n,
		found.name,
		found.sourceRun,
	].join("\n");
	const known =
		held.get(key) ?? ReplayReading.estimate(records, found, through);
	held.set(key, known);
	return known;
}
