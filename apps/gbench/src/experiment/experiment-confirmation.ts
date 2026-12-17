// Whether new answers bear a keep out (the compare spec §3, "A keep is to be confirmed"): the one definition, and all that
// reads it. Versions are chosen for how their answers looked, so part of it is luck; the answers drawn after have none of
// it. An experiment of 15 versions, none better, shows a false "better" one time in four.
import {
	type Finding,
	type KeepConfirmation,
	keepWords,
	type VerdictKind,
	type VersionKey,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import type { ComparisonRecord, ExperimentRecord } from "../records";
import { ANSWERS_LEAST, drawsOf } from "./experiment-draws";
import { keepsOn } from "./experiment-reference";
import type { ExperimentContext } from "./experiment-rounds";
import { olderRubricOf, rubricsOf } from "./experiment-rubric";
import {
	criteriaOf,
	type HeldVersion,
	ORIGINAL,
	versionsOf,
} from "./experiment-versions";
import { targetsOf } from "./version-targets";

/** What a kept version is measured from: the original; where it was never sent, what was first compared with. */
export const startOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): VersionKey => {
	const versions = versionsOf(context, experiment);
	if (versions.has(ORIGINAL)) return ORIGINAL;
	return (
		context.records.comparisons
			.of(experiment.id)
			.find((each) => each.setup.kind !== "selfCheck" && !each.setup.imported)
			?.b ??
		[...versions.keys()][0] ??
		ORIGINAL
	);
};

/**
 * What a version's keep is measured against: the other side of the comparison it was kept on, where the claim was made
 * (the baseline then, whatever it is now); a version not kept on a comparison, from the start.
 */
export const measuredFrom = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	key: VersionKey,
): VersionKey => {
	const [kept] = keepsOn(context, experiment, key);
	const on = context.records.comparisons
		.of(experiment.id)
		.find(({ id }) => id === kept?.comparison);
	const other = on && (on.a === key ? on.b : on.b === key ? on.a : undefined);
	return other && other !== key ? other : startOf(context, experiment);
};

/** What comparisons read, by a try's address. */
const readIn = (
	context: ExperimentContext,
	comparisons: readonly number[],
): ReadonlySet<string> =>
	new Set(
		comparisons
			.flatMap((id) => context.records.comparisons.pairsOf(id))
			.flatMap((pair) => [pair.a, pair.b])
			.map((side) => `v:${side.variant}/t:${side.n}`),
	);

/** Every comparison a keep of the experiment stood on, one that still waits for the human too. */
const keptOnAll = (context: ExperimentContext, experiment: ExperimentRecord) =>
	context.records.verdicts
		.of(experiment.id)
		.flatMap((each) =>
			each.kind === "keep" && each.by === "agent"
				? (each.comparison ?? [])
				: [],
		);

/** The answers that are new to no comparison of these two: what one of theirs read, and what any keep stood on. */
export const spentBy = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	a: VersionKey,
	b: VersionKey,
	/** A comparison drawn again: what it read is not spent by it. */
	except?: number,
): ReadonlySet<string> =>
	readIn(context, [
		...context.records.comparisons
			.of(experiment.id)
			.filter(
				(each) =>
					each.id !== except &&
					[a, b].every((key) => key === each.a || key === each.b),
			)
			.map(({ id }) => id),
		...keptOnAll(context, experiment),
	]);

/** A kept version against what it was kept over, made after the comparison it was kept on. */
export function measuresKeep(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	{ id, a, b, setup }: ComparisonRecord,
): boolean {
	const [kept] = keepsOn(context, experiment, a);
	return (
		kept !== undefined &&
		setup.kind !== "selfCheck" &&
		!setup.imported &&
		a !== b &&
		b === measuredFrom(context, experiment, a) &&
		id > (kept.comparison ?? 0)
	);
}

const CASES_LEAST = 0.9;

/** Why one of those confirms nothing, whatever it found; undefined for a confirmation. `anyRubric`: but for a rubric that changed since. */
export function shortOfConfirming(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	record: ComparisonRecord,
	anyRubric = false,
): string | undefined {
	const { id, a, setup } = record;
	const rubric = olderRubricOf(experiment, record);
	if (rubric && !anyRubric)
		return `it was judged under rubric ${rubric}, and another holds now`;
	if (setup.kind === "look") return "it is a pilot";
	if (setup.isVoid) return "too many sends failed or pairs have no pick";
	// choosing the cases is choosing the answer: those the keep rests on, nearly all
	const [kept] = keepsOn(context, experiment, a);
	const casesOf = (n: number) =>
		Map.groupBy(context.records.comparisons.pairsOf(n), (pair) => pair.case);
	const read = casesOf(id);
	const asked = [...casesOf(kept?.comparison ?? id).keys()];
	const whole = asked.filter(
		(each) => (read.get(each)?.length ?? 0) >= ANSWERS_LEAST,
	).length;
	if (whole < CASES_LEAST * asked.length)
		return `on ${whole} of ${asked.length} cases that the keep rests on, with ${ANSWERS_LEAST} fresh samples of both`;
	const before = keptOnAll(context, experiment).filter((each) => each < id);
	const spent = readIn(context, before);
	return [...readIn(context, [id])].some((address) => spent.has(address))
		? "it reads samples that a keep rests on"
		: undefined;
}

/** By the newest confirmation's finding; `open`: worse, and no word of the human since. */
const STATES: Record<string, KeepConfirmation["state"]> = {
	none: "waiting",
	better: "confirmed",
	worse: "overruled",
	open: "worse",
};

/** A version's keep as new answers leave it; undefined when it is not kept, or is the start itself. */
export function confirmationOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	key: VersionKey,
): KeepConfirmation | undefined {
	const keeps = keepsOn(context, experiment, key);
	const against = measuredFrom(context, experiment, key);
	// the start kept is no claim of a change: nothing to bear out
	if (!keeps.length || key === startOf(context, experiment)) return undefined;
	if (criteriaOf(experiment.rubrics.at(-1)).length === 0)
		return { state: "unchecked", against, by: [] };
	const told = context.records.comparisons
		.of(experiment.id)
		.filter(
			(each) =>
				each.a === key &&
				each.setup.found &&
				measuresKeep(context, experiment, each) &&
				!shortOfConfirming(context, experiment, each, true),
		);
	const held = told.filter((each) => !olderRubricOf(experiment, each));
	const by = held.map(({ id, setup }) => ({
		n: id,
		found: setup.found as Finding,
	}));
	const worseAt = held.findLast(({ setup }) => setup.found === "worse")?.ended;
	const isOpen =
		worseAt !== undefined &&
		!keeps.some(({ agreedWords, at }) => agreedWords && at > worseAt);
	const last = isOpen ? "open" : (by.at(-1)?.found ?? "none");
	// a guardrail never read on the fresh samples confirms nothing: held only where read (v1-F27)
	const unchecked = (held.at(-1)?.setup.evidence ?? [])
		.filter((each) => each.guardrail === "not checked")
		.map((each) => each.criterion);
	const found = STATES[last] ?? "not settled";
	const state =
		found === "confirmed" && unchecked.length ? "guardrail not checked" : found;
	const past = state === "waiting" ? told.at(-1) : undefined;
	const older = past && {
		n: past.id,
		found: past.setup.found as Finding,
		rubric: past.setup.rubric ?? 1,
		now: rubricsOf(experiment).length,
	};
	const { dollars = 0, open } =
		state === "waiting"
			? lackingFor(context, experiment, key, against, older !== undefined)
			: {};
	// what the newest comparison that tells found, criterion by criterion, and what the version targets (criterion-verdicts#D3)
	const evidence = held.at(-1)?.setup.evidence;
	const targets = targetsOf(context, experiment.id, key);
	return {
		...{ state, against, by },
		...(evidence ? { evidence } : {}),
		...(targets.length ? { targets } : {}),
		...(state === "guardrail not checked" ? { unchecked } : {}),
		...(older ? { older } : {}),
		...(dollars ? { dollars } : {}),
		...(open ? { open } : {}),
	};
}

/**
 * What a kept version still lacks to be confirmed, with the lines that get it: its judges' picks while a comparison on new
 * answers is out, other judges where the rubric changed since, else new answers of the two, where they lack them.
 */
function lackingFor(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	key: VersionKey,
	against: VersionKey,
	isToldBefore: boolean,
): { next: string[]; dollars: number; open?: number } {
	const versions = versionsOf(context, experiment);
	const both = [key, against].flatMap((each) => versions.get(each) ?? []);
	const lineOf = (...flag: string[]) =>
		gbenchLine("compare", ...both.map(({ address }) => address), ...flag);
	const measured = context.records.comparisons
		.of(experiment.id)
		.filter(
			(each) =>
				each.a === key &&
				each.setup.kind === "full" &&
				measuresKeep(context, experiment, each),
		);
	const open = measured.findLast((each) => !each.ended)?.id;
	if (open) return { next: [lineOf()], dollars: 0, open };
	if (isToldBefore) return { next: [lineOf("--again")], dollars: 0 };
	const spent = spentBy(context, experiment, key, against);
	const draws = drawsOf(context, both, spent);
	return {
		next: [...draws.map(({ line }) => line), lineOf("--fresh")],
		dollars: draws.reduce((sum, each) => sum + each.dollars, 0),
	};
}

/** The version kept last, held or still the human's to confirm, whatever was named the baseline since. */
export const lastKept = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): HeldVersion | undefined =>
	[...versionsOf(context, experiment).values()]
		.flatMap((version) => {
			const keep = keepsOn(context, experiment, version.key).at(-1);
			return keep ? [{ version, at: keep.at }] : [];
		})
		.sort((one, other) => (one.at < other.at ? -1 : 1))
		.at(-1)?.version;

/** New answers found the last kept version worse, and the human has not said yet whether it stays. */
export const isKeepInDoubt = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): boolean => {
	const kept = lastKept(context, experiment);
	return (
		!experiment.ended &&
		kept !== undefined &&
		confirmationOf(context, experiment, kept.key)?.state === "worse"
	);
};

export const dueLine = (context: ExperimentContext): string | undefined => {
	const experiment = context.records.experiments.current();
	const kept = experiment && lastKept(context, experiment);
	return kept &&
		confirmationOf(context, experiment, kept.key)?.state === "waiting"
		? afterKeep(context, experiment, kept).next[0]
		: undefined;
};

const humanLine = ({ address }: HeldVersion, kind: "keep" | "drop") =>
	gbenchLine("decide", address, kind, "<reason>", "--agreed", "<their words>");

/** What a decision of the agent's alone has to wait for, with the lines that get it; undefined when nothing. */
export function waitsForKeep(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
	kind: VerdictKind,
): { refused: string; next: string[] } | undefined {
	if (kind === "drop")
		return keepsOn(context, experiment, version.key).some(
			(each) => each.agreedWords !== undefined,
		) || confirmationOf(context, experiment, version.key)?.state === "worse"
			? {
					refused: `${version.label} is kept: only the human drops it now`,
					next: [humanLine(version, "drop")],
				}
			: undefined;
	const kept = kind === "keep" && lastKept(context, experiment);
	// a keep the human has not said yes to is a proposal: it is not kept, and it is theirs first
	const isProposed =
		kept &&
		kept.key !== version.key &&
		keepsOn(context, experiment, kept.key).at(-1)?.state === "waiting";
	if (kept && isProposed)
		return {
			refused: `${kept.label} is proposed for keep: the human decides on it before another is kept`,
			next: [humanLine(kept, "keep"), humanLine(kept, "drop")],
		};
	const confirmation = kept && confirmationOf(context, experiment, kept.key);
	if (!confirmation) return undefined;
	const { state } = confirmation;
	if (state !== "worse" && (state !== "waiting" || kept.key === version.key))
		return undefined;
	const until =
		state === "worse"
			? "No other is kept before they have said"
			: "That comes before the next keep, or the human's word (--agreed)";
	return {
		refused: `${keepWords(kept.label, confirmation)} ${until}`,
		next: afterKeep(context, experiment, kept).next,
	};
}

/** A kept version's state in words, and the lines it asks for. */
export function afterKeep(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	kept: HeldVersion,
): { text: string[]; next: string[] } {
	const confirmation = confirmationOf(context, experiment, kept.key);
	if (!confirmation) return { text: [], next: [] };
	const { state, against } = confirmation;
	const { mode = "ask", samples = 5 } = experiment.mandate.confirm ?? {};
	// a keep waiting for new samples: confirm is the one way, asked first unless the mandate says the agent runs it
	if (
		state === "waiting" &&
		confirmation.open === undefined &&
		confirmation.older === undefined
	) {
		const line = gbenchLine("confirm", kept.address, "--samples", `${samples}`);
		const cost = confirmation.dollars
			? `, about ${moneyText(confirmation.dollars)}`
			: "";
		return {
			text: [
				keepWords(kept.label, confirmation),
				...(mode === "ask"
					? [
							`ask the person "Confirm ${kept.label} on ${samples} new samples per case${cost}?", then run it on their yes`,
						]
					: mode === "auto"
						? [`confirm it now, within the budget${cost}`]
						: []),
			],
			next: mode === "off" ? [] : [line],
		};
	}
	return {
		text: [keepWords(kept.label, confirmation)],
		next:
			state === "worse"
				? [humanLine(kept, "drop"), humanLine(kept, "keep")]
				: state === "waiting"
					? lackingFor(
							context,
							experiment,
							kept.key,
							against,
							confirmation.older !== undefined,
						).next
					: [],
	};
}
