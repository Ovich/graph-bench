// A version's replays beside the original's, case by case, as they come in: what `try --until replays` leaves to read
// together before any judge does.
import { Cases } from "../cases";
import type { Records } from "../records";
import { originalIn } from "./experiment-state";
import { heldReplays } from "./held-replays";

interface ReplayPair {
	/** Its own from the first replay on, and the one a comparison of them all gives it. */
	id: string;
	case: string;
	a: string;
	b: string;
}

export function replaysOf(
	records: Records,
	n: number,
	version: string,
):
	| { original: string; pairs: ReplayPair[]; conversations: number }
	| undefined {
	const experiment = records.experiments.get(n);
	if (!experiment) return undefined;
	const original = originalIn(records, experiment);
	const held = heldReplays(records, experiment);
	// the order a comparison has its cases in
	const cases = Cases.inSet(records, experiment.setup.cases?.tuning).sort(
		(one, other) => one.name.localeCompare(other.name),
	);
	const most = Math.max(
		experiment.setup.replays ?? 1,
		...held.map(({ k }) => k),
	);
	const on = (name: string, side: string) =>
		held.filter((each) => each.caseName === name && each.version === side);
	const pairs = cases.flatMap(({ name }, at) => {
		const before = on(name, original);
		return on(name, version).map(({ k, sampleId }) => ({
			id: `p${at * most + k}`,
			case: name,
			a: before.find((each) => each.k === k)?.sampleId ?? "",
			b: sampleId,
		}));
	});
	const shown = new Set(pairs.map((each) => each.case));
	return {
		original,
		pairs,
		conversations: Cases.countedOf(cases.filter(({ name }) => shown.has(name)))
			.threads,
	};
}
