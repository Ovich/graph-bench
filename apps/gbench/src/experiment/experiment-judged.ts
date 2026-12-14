// Who judged a version (the compare spec §4): never the agent that wrote it. A decision rests on one of these judgments, and
// is refused without; what was decided before that was asked is read as it was.
import {
	type DecisionBasis,
	NO_OTHER_JUDGE,
	type VerdictKind,
	type VersionJudgment,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import type {
	ComparisonRecord,
	ExperimentRecord,
	VerdictRecord,
} from "../records";
import type { ExperimentContext } from "./experiment-rounds";
import { type HeldVersion, versionOfVariant } from "./experiment-versions";
import { gradesByVariantOf } from "./round-grades";

/** The finished comparisons a version was judged in, the newest last; the judge's own check and unread ones left out. */
export const comparisonsOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
): ComparisonRecord[] =>
	context.records.comparisons
		.of(experiment.id)
		.filter(
			(each) =>
				each.ended &&
				each.setup.kind !== "same" &&
				(each.a === version.key || each.b === version.key),
		);

/** Every judgment a version has from another than its author, the strongest first. */
export function judgmentsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
): VersionJudgment[] {
	const { records } = context;
	const held = comparisonsOf(context, experiment, version);
	const newest = (kind: "full" | "look") =>
		held.findLast((each) => each.setup.kind === kind)?.id;
	const [full, look] = [newest("full"), newest("look")];
	const names = new Set(version.variants.map((variant) => variant.name));
	const marks = gradesByVariantOf(context, experiment);
	const checks = (experiment.mandate.checks ?? []).filter(
		(check) =>
			check.by === "script" &&
			[...names].some((name) =>
				marks.get(name)?.some((mark) => mark.check === check.name),
			),
	);
	const peers = records.verdicts
		.of(experiment.id)
		.flatMap((each) =>
			each.by !== "agent" && names.has(each.variant) ? [each.by.peer] : [],
		);
	const isSilent = version.variants.every(
		(variant) => records.tries.answeredOf(variant.name).count === 0,
	);
	return [
		...(full ? [{ on: "comparison" as const, n: full }] : []),
		...checks.map(({ name }) => ({ on: "script" as const, check: name })),
		...(look
			? [{ on: "comparison" as const, n: look, look: true as const }]
			: []),
		...[...new Set(peers)].map((by) => ({ on: "peer" as const, by })),
		...(isSilent ? [{ on: "no answer" as const }] : []),
	];
}

/** A judgment as it is typed after `--on`, and kept in the records. */
export const typedOf = (judgment: VersionJudgment): string => {
	switch (judgment.on) {
		case "comparison":
		case "person":
			return judgment.on;
		case "script":
			return `check:${judgment.check}`;
		case "peer":
			return `peer:${judgment.by}`;
		case "no answer":
			return judgment.on;
	}
};

/** The one condition (the person, 2026-12-14): what each kind of decision can rest on. */
const canRest = (kind: VerdictKind, judgment: VersionJudgment): boolean => {
	switch (judgment.on) {
		case "person":
		case "script":
			return true;
		case "comparison":
			return kind !== "keep" || !judgment.look;
		case "peer":
			return kind !== "keep";
		case "no answer":
			return kind === "drop";
	}
};

/** What a decision rests on, or why it is refused and the command that gets it a judge. */
export function evidenceFor(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	asked: {
		variant: string;
		kind: VerdictKind;
		/** `--on`, as typed. */
		on?: string;
		isPersons: boolean;
	},
): { judgment: VersionJudgment } | { refused: string; next: string } {
	const { kind, on, variant } = asked;
	const version = versionOfVariant(context, experiment, variant);
	const all = [
		...(version ? judgmentsOf(context, experiment, version) : []),
		...(asked.isPersons ? [{ on: "person" as const }] : []),
	].filter((each) => canRest(kind, each));
	const judgment = all.find(
		(each) =>
			on === undefined ||
			typedOf(each) === on ||
			(on === "peer" && each.on === on),
	);
	if (judgment) return { judgment };
	const isKeep = kind === "keep";
	return {
		refused: `${on ? `nothing to rest on by --on ${on}` : "no one but its author has judged it"}: ${isKeep ? "a keep rests on a full comparison, a script's count or the person" : `${kind === "next" ? "go on" : "drop"} rests on a look, a comparison, a peer, a script's count or the person`}`,
		next: gbenchLine(
			"compare",
			`v:${variant}`,
			...(isKeep ? [] : ["--pairs", "1"]),
		),
	};
}

/** Who marked a version, where nothing better is on record: only what is known. */
export function recordedJudge(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	variant: string,
): string {
	const marks =
		versionOfVariant(context, experiment, variant)?.variants.flatMap(
			({ name }) => gradesByVariantOf(context, experiment).get(name) ?? [],
		) ?? [];
	const others = marks.filter((mark) => mark.by !== "agent");
	const blind = others.find((mark) => mark.blind);
	const named = blind ?? others[0];
	return named
		? `marked ${blind ? "blind " : ""}by ${named.by}${blind ? "" : ", not through a blind file"}`
		: NO_OTHER_JUDGE;
}

/** What a filed decision rests on. */
export function basisOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	verdict: VerdictRecord,
): DecisionBasis {
	const { restsOn, comparison } = verdict;
	if (restsOn === "comparison" && comparison !== undefined) {
		const kind = context.records.comparisons.get(comparison)?.setup.kind;
		return {
			on: "comparison",
			n: comparison,
			...(kind === "look" ? { look: true } : {}),
		};
	}
	if (restsOn === "person" || restsOn === "no answer") return { on: restsOn };
	const [, by, name = ""] = /^(check|peer):(.*)$/.exec(restsOn ?? "") ?? [];
	if (by)
		return by === "peer"
			? { on: "peer", by: name }
			: { on: "script", check: name };
	return {
		on: "recorded",
		judged: recordedJudge(context, experiment, verdict.variant),
	};
}

/** The basis as a decision's row keeps it, with the comparison it stands beside whatever it rests on. */
export function restedOn(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	variant: string,
	judgment: VersionJudgment,
): Pick<VerdictRecord, "restsOn" | "comparison"> {
	const version = versionOfVariant(context, experiment, variant);
	const beside =
		judgment.on === "comparison"
			? judgment.n
			: version && comparisonsOf(context, experiment, version).at(-1)?.id;
	return {
		restsOn: typedOf(judgment),
		...(beside === undefined ? {} : { comparison: beside }),
	};
}

/** In a decision's line. */
export function basisWords(basis: DecisionBasis): string {
	switch (basis.on) {
		case "comparison":
			return `${basis.look ? "a look, " : ""}compare:${basis.n}`;
		case "script":
			return `the script's count of ${basis.check}`;
		case "peer":
			return `${basis.by}'s verdict`;
		case "person":
			return "the person";
		case "no answer":
			return "its failed sends: it never answered";
		case "recorded":
			return basis.judged;
	}
}
