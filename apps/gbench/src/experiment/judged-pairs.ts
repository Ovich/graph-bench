// Which comparisons a version is judged in, decided here alone: against the original, and against the version it was
// built on when the experiment holds it; on a confirming set, against the original alone; a round in waves left open, at
// its wave alone. Start, try, finish, the verdict and the overview read it from here.
import type { ComparisonWave } from "@graph-bench/contracts";
import type { JudgedExperiment } from "../compare";
import type { VerbContext } from "../lib/verb-handler";
import type { ComparisonSetup, ExperimentRecord, Records } from "../records";
import { Versions, type VersionsAt } from "../versions";
import { originalIn } from "./experiment-state";
import type { Compared } from "./scored";
import { setAsideIn } from "./set-aside";

/** The version another was built on, as git shows it, when the experiment holds it. */
function parentIn(
	at: VersionsAt,
	{ setup }: ExperimentRecord,
	version: string,
): string | undefined {
	const parent = Versions.parentOf(at, version, setup.original);
	return parent && parent !== version && setup.versions.includes(parent)
		? parent
		: undefined;
}

/** The original against itself: the spread a version's result is held to, judged with the line that asks it. */
export const isSelfCheck = ({ a, b }: Pick<Compared, "a" | "b">): boolean =>
	a === b;

/**
 * The comparisons a version is judged in: the original against it, then the version it was built on against it; on a
 * confirming `set` (a confirmation, test or fresh), the original's alone. `withSelfCheck`: the original against itself
 * first, as start asks it once for every version it judges.
 */
export function judgedPairsOf(
	at: VersionsAt,
	experiment: ExperimentRecord,
	version: string,
	{
		set,
		withSelfCheck,
	}: { set?: ComparisonSetup["set"]; withSelfCheck?: boolean } = {},
): Compared[] {
	const original = originalIn(at.records, experiment);
	const parent = set ? undefined : parentIn(at, experiment, version);
	return [
		...(withSelfCheck ? [{ a: original, b: original }] : []),
		{ a: original, b: version, ...(set ? { set } : {}) },
		...(parent ? [{ a: parent, b: version }] : []),
	];
}

/**
 * The wave a version's round stands at while it is left open (stopped, a quick look, or cut short): the wave its last
 * judged comparison was drawn after; none for a round complete, or a version with no round in waves. A re-ask of the
 * questions judges what it holds there again, never its replays sent to the full set (sequential-testing §2.9).
 */
export function waveLeftOpenOf(
	records: Records,
	{ setup }: ExperimentRecord,
	version: string,
): ComparisonWave | undefined {
	const round = setup.rounds?.[version];
	const waves = setup.waves?.conversations.length ?? 0;
	if (!round || round.done.some(({ wave }) => wave === waves)) return undefined;
	const last = round.done.at(-1);
	return last && records.comparisons.get(last.comparison)?.setup.wave;
}

/**
 * The comparisons start asks: the original against itself, and each version judged and not set aside against the
 * original and against the version it was built on.
 */
export function pairsStartAsksOf(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	judged: JudgedExperiment,
): { versions: string[]; asked: Compared[] } {
	const at = Versions.at(context);
	const original = originalIn(context.records, experiment);
	const setAside = setAsideIn(experiment);
	const versions = experiment.setup.versions.filter(
		(name) =>
			name !== original &&
			!setAside.has(name) &&
			judged.samplesOf(name, false).length,
	);
	return {
		versions,
		asked: versions.length
			? versions.flatMap((version, index) => {
					// a round left open keeps its wave: what it holds judged again there, never against its parent
					const wave = waveLeftOpenOf(context.records, experiment, version);
					if (!wave)
						return judgedPairsOf(at, experiment, version, {
							withSelfCheck: index === 0,
						});
					return [
						...(index === 0 ? [{ a: original, b: original }] : []),
						{ a: original, b: version, wave },
					];
				})
			: [{ a: original, b: original }],
	};
}
