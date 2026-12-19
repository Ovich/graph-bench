// An experiment as it stands (node-replay §3): the wizard's steps, its parts, what its own samples spent; the page and
// `show '@exp'` read it, and every gate before a round.
import {
	CONFIDENCE,
	type ExperimentPhase,
	type ExperimentState,
	keepsOf,
	leastCasesAt,
	tuningConfidence,
	WIZARD_STEPS,
	type WizardStep,
} from "@graph-bench/contracts";
import { Cases } from "../cases";
import { plural } from "../lib/plural";
import type { ExperimentRecord, ExperimentSetup, Records } from "../records";
import { Replay } from "../replay";
import { Versions } from "../versions";

import {
	proposalOf,
	rubricsOf,
	toJudgeAgainOf,
	turnedDownOf,
} from "./rubric-history";

export const experimentAddress = (n: number): string => `exp:${n}`;

/** The prefix of every sample replayed under the experiment: `exp:<n>/`. */
export const ownPrefix = (n: number): string => `${experimentAddress(n)}/`;

/** Whether a step's part is there; versions default to every one known, the pinned original at least. */
export function isStepSet(
	records: Records,
	setup: ExperimentSetup,
	step: WizardStep,
): boolean {
	switch (step) {
		case "cases":
			return setup.cases !== undefined;
		case "versions":
			return versionsOf(records, setup).length > 0;
		case "rubric":
			return setup.rubric !== undefined;
		case "mandate":
			return setup.mandate !== undefined;
		case "start":
			return WIZARD_STEPS.slice(0, -1).every((each) =>
				isStepSet(records, setup, each),
			);
	}
}

/** The versions whose last decision, in any experiment, dropped them. */
function droppedVersions(records: Records): Set<string> {
	const last = new Map(
		records.experiments
			.list()
			.flatMap(({ n }) => records.decisions.of(n))
			.sort((one, other) => one.at.localeCompare(other.at))
			.map((each) => [each.version, each.kind]),
	);
	return new Set(
		[...last].flatMap(([version, kind]) => (kind === "drop" ? [version] : [])),
	);
}

/** The versions a draft compares unless named: the pinned original first, then every other on disk that was not dropped. */
export function defaultVersionsOf(records: Records): string[] {
	const dropped = droppedVersions(records);
	const known = Versions.present(records).filter(
		(each) => each.original || !dropped.has(each.name),
	);
	return known.some((each) => each.original)
		? known.map((each) => each.name)
		: [];
}

/** The versions it compares: as set, or by default. */
export const versionsOf = (
	records: Records,
	setup: ExperimentSetup,
): string[] => setup.versions ?? defaultVersionsOf(records);

/** The versions step settled by itself, no one asked, where the original is the only one: the others join with a round. */
export function withOriginalAlone(
	records: Records,
	setup: ExperimentSetup,
	at: string,
): ExperimentSetup {
	const versions = versionsOf(records, setup);
	return openStepOf(setup) === "versions" && versions.length === 1
		? {
				...setup,
				versions,
				oks: [...setup.oks, { step: "versions", at, versions: 1 }],
			}
		: setup;
}

/** How many cases or versions joined a step after the person's ok on it. */
function joinedSince(
	records: Records,
	{ cases, versions }: ExperimentSetup,
	ok: ExperimentSetup["oks"][number],
): string | undefined {
	const isAfter = ({ added }: { added: string }) => added > ok.at;
	if (ok.step === "cases" && cases) {
		const joined = [cases.tuning, ...(cases.test ? [cases.test] : [])]
			.flatMap((tag) => Cases.tagged(records, tag))
			.filter(isAfter).length;
		return joined ? plural(joined, "case") : undefined;
	}
	if (ok.step !== "versions" || !versions) return undefined;
	const joined =
		ok.versions === undefined
			? versions
					.flatMap((name) => records.versions.get(name) ?? [])
					.filter(isAfter).length
			: versions.length - ok.versions;
	return joined > 0 ? plural(joined, "version") : undefined;
}

/** The person's ok on what a closed step holds now: the rubric's and the budget's change with them, each with its own words. */
function okOf(records: Records, setup: ExperimentSetup, step: WizardStep) {
	const ok = setup.oks.find((each) => each.step === step);
	if (!ok) return {};
	const { rubrics, mandate } = setup;
	const changed =
		step === "rubric"
			? rubrics?.at(-1)
			: step === "mandate" && mandate?.changed
				? { at: mandate.changed, words: mandate.why }
				: undefined;
	const { at, words } = changed ?? ok;
	const since = joinedSince(records, setup, ok);
	return {
		ok: at,
		...(words ? { words } : {}),
		...(since ? { since } : {}),
	};
}

/** The first step without the person's ok; none once the yes is given. */
export const openStepOf = (setup: ExperimentSetup): WizardStep | undefined =>
	WIZARD_STEPS.find((step) => !setup.oks.some((ok) => ok.step === step));

/** What its own samples cost, and how many it holds of its own and reused. */
export function spendOf(
	records: Records,
	experiment: ExperimentRecord,
): { spent: number; own: number; reused: number; calls: number } {
	const held = records.experiments.held(experiment.n);
	const prefix = ownPrefix(experiment.n);
	const own = records.samples.headsNamed(
		held.map((each) => each.sampleId).filter((id) => id.startsWith(prefix)),
	);
	return {
		spent: own.reduce((sum, each) => sum + each.cost, 0),
		own: own.length,
		reused: held.length - own.length,
		calls: own.reduce((sum, each) => sum + each.calls, 0),
	};
}

/** The threads that give cases to both tags, when there are any: one input asked in both counts too. */
function inBothOf(records: Records, tuning: string, test: string) {
	const tuned = Cases.tagged(records, tuning);
	const held = Cases.tagged(records, test);
	const keys = Cases.threadsOf([...tuned, ...held]);
	const of = new Set(tuned.map(({ name }) => keys.get(name)));
	const inBoth = new Set(
		held.map(({ name }) => keys.get(name)).filter((key) => of.has(key)),
	).size;
	return inBoth ? { inBoth } : {};
}

/** Samples per case and version a round is priced at before it names `--n`. */
export const ESTIMATE_N = 3;

/** What a round of one version may cost, from its cases' recorded calls. */
const perVersionOf = (records: Records, tag: string) =>
	Cases.tagged(records, tag).reduce(
		(sum, each) => sum + ESTIMATE_N * Replay.estimate(records, each).cost,
		0,
	);

export function stateOf(
	records: Records,
	experiment: ExperimentRecord,
): ExperimentState {
	const { setup } = experiment;
	const spend = spendOf(records, experiment);
	const asks = records.experiments.asks(experiment.n);
	const proposal = experiment.state !== "ended" && proposalOf(setup);
	const onFresh = new Set(
		records.comparisons
			.of(experiment.n)
			.flatMap(({ n, setup }) => (setup.set === "fresh" ? [n] : [])),
	);
	const decisions = records.decisions.of(experiment.n).map((each) => ({
		...each,
		...(onFresh.has(each.comparison ?? 0) ? { onTuning: true as const } : {}),
	}));
	const open = openStepOf(setup);
	const versions = setup.versions ?? defaultVersionsOf(records);
	const dropped =
		experiment.state === "draft"
			? [...droppedVersions(records)].filter(
					(name) =>
						!versions.includes(name) &&
						Versions.present(records).some((each) => each.name === name),
				)
			: [];
	const tried = versions.filter(
		(name) => !records.versions.get(name)?.original,
	).length;
	const tagged = (tag: string, confidence: number) => ({
		tag,
		...Cases.countedOf(Cases.tagged(records, tag)),
		needed: leastCasesAt(confidence),
	});
	return {
		n: experiment.n,
		address: experimentAddress(experiment.n),
		question: experiment.question,
		...(experiment.why ? { why: experiment.why } : {}),
		phase: phaseOf(experiment, spend.spent, asks),
		opened: experiment.opened,
		...(experiment.ended ? { ended: experiment.ended } : {}),
		steps: WIZARD_STEPS.map((step) => ({
			step,
			set: isStepSet(records, setup, step),
			...okOf(records, setup, step),
		})),
		...(open ? { open } : {}),
		...(setup.cases
			? {
					cases: {
						tuning: tagged(
							setup.cases.tuning,
							tuningConfidence(Boolean(setup.cases.test), tried),
						),
						...(setup.cases.test
							? {
									test: tagged(setup.cases.test, CONFIDENCE),
									...inBothOf(records, setup.cases.tuning, setup.cases.test),
								}
							: {}),
					},
				}
			: {}),
		...(versions.length
			? {
					versions: versions.map((name) => {
						const present = Versions.present(records);
						const version = records.versions.get(name);
						return {
							name,
							commit: version?.commit ?? "",
							original: version?.original ?? false,
							...(present.some((each) => each.name === name)
								? {}
								: { missing: true as const }),
						};
					}),
				}
			: {}),
		...(dropped.length ? { droppedVersions: dropped } : {}),
		...(setup.rubric ? { rubric: setup.rubric } : {}),
		rubrics: rubricsOf(setup),
		...(proposal ? { proposal } : {}),
		...(setup.turnedDown ? { turnedDown: turnedDownOf(setup) } : {}),
		toJudgeAgain: toJudgeAgainOf(records, experiment),
		...(setup.mandate ? { mandate: setup.mandate } : {}),
		...(experiment.state === "draft" && setup.cases
			? { perVersion: perVersionOf(records, setup.cases.tuning) }
			: {}),
		spent: spend.spent,
		samples: { own: spend.own, reused: spend.reused },
		asks,
		decisions,
		keeps: keepsOf(decisions),
	};
}

function phaseOf(
	experiment: ExperimentRecord,
	spent: number,
	asks: { answer?: string }[],
): ExperimentPhase {
	if (experiment.state !== "running") return experiment.state;
	if (asks.some((each) => each.answer === undefined))
		return "waiting for the human";
	const budget = experiment.setup.mandate?.budget;
	// a $0 experiment (SH-5) runs until something is spent: then a paid send is refused as over budget
	return budget !== undefined && spent >= budget && (budget > 0 || spent > 0)
		? "budget reached"
		: "running";
}
