// What nobody but the person can give before a first version (runs-cases-waves#D36): a budget for the original's replays,
// or the yes to keep the app's calls whole. Read for the page alone: no command waits for it.
import type { YourTurn } from "@graph-bench/contracts";
import { Capture } from "../capture";
import { Cost, capOf, spendingOf } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { type CaseRecord, type ExperimentRecord, Records } from "../records";
import { type Estimate, Replay } from "../replay";
import { casesFoundOf, casesThere } from "./cases-picked";
import { originalIn } from "./experiment-state";
import { finalStepOf } from "./final-step";
import { Halts } from "./halts";
import { REPLAYS, toPayFor } from "./replays";
import { wantedOf } from "./waves";
import { Work } from "./work";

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
	return records.keptUntilChanged(`your turn on exp:${experiment.n}`, () =>
		turnNow(records, experiment),
	);
}

function turnNow(
	records: Records,
	experiment: ExperimentRecord,
): YourTurn | undefined {
	const { setup } = experiment;
	const { workOn } = setup.file.read;
	const original = originalIn(records, experiment);
	const context = { records, folder: records.project.folder };
	const asked = wantedOf(setup, original);
	const { order, lacking } = casesThere(context, experiment, original);
	// with no case there is nothing to pay for: capture comes first
	if (!asked.size && !order.length)
		return lacking.callsUnkept.length && Capture.isOffFor(records, workOn.graph)
			? { kind: "capture" }
			: undefined;
	const left = capOf(records) ? spendingOf(records)?.left : undefined;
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
			cases: casesToPrice(records, experiment, [...wanted.keys()]),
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
		halt?.next?.startsWith(gbenchLine("budget")) === true &&
		halt.at >= opened &&
		halt.at >= (capOf(records)?.at ?? "")
	);
}

const throughOf = ({ setup }: ExperimentRecord): { through?: string } => {
	const through = finalStepOf(setup.file.read);
	return through ? { through } : {};
};

/** Each of these cases, one no line asked for yet read from its run once, what it was given let go: a price needs none of it. */
function casesToPrice(
	records: Records,
	experiment: ExperimentRecord,
	names: readonly string[],
): CaseRecord[] {
	const read = Records.memoryOf(
		records,
		"cases to price",
		() => new Map<string, CaseRecord>(),
	);
	const keyOf = (name: string) => `${experiment.n}/${name}`;
	const unread = names.filter((name) => !read.has(keyOf(name)));
	if (unread.length) {
		const context = { records, folder: records.project.folder };
		for (const { seed: _, ...found } of casesFoundOf(
			context,
			experiment,
			unread,
		).cases)
			read.set(keyOf(found.name), { ...found, input: undefined });
	}
	return names.flatMap((name) => read.get(keyOf(name)) ?? []);
}

/** What a recorded case's calls cost never changes but with the prices: read once. */
function estimateOf(
	records: Records,
	experiment: ExperimentRecord,
	found: CaseRecord,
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
	].join("\n");
	const known = held.get(key) ?? Replay.estimate(records, found, through);
	held.set(key, known);
	return known;
}
