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
const comparisonsOf = (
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

/** What scripts counted on a version's answers, per check of the rubric. */
export function countsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
): { name: string; by: string; count: number; of: number }[] {
	const marks = gradesByVariantOf(context, experiment);
	return (experiment.mandate.checks ?? []).flatMap(({ name, by }) => {
		const held = version.variants.flatMap((variant) =>
			(marks.get(variant.name) ?? []).filter((mark) => mark.check === name),
		);
		return by === "script" && held[0]
			? [
					{
						name,
						by: held[0].by,
						count: held.filter((mark) => mark.ok).length,
						of: held.length,
					},
				]
			: [];
	});
}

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
		...countsOf(context, experiment, version).map(({ name, count, of }) => ({
			on: "script" as const,
			check: name,
			count,
			of,
		})),
		...(look
			? [{ on: "comparison" as const, n: look, look: true as const }]
			: []),
		...[...new Set(peers)].map((by) => ({ on: "peer" as const, by })),
		...(isSilent ? [{ on: "no answer" as const }] : []),
	];
}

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
			(each.on === "script" ? `check:${each.check}` : each.on) === on,
	);
	if (judgment) return { judgment };
	const isKeep = kind === "keep";
	const known = recordedJudge(context, experiment, variant);
	const why = on
		? `nothing to rest on by --on ${on}`
		: `no one but its author has judged it${known === NO_OTHER_JUDGE ? "" : ` (${known}: no pick between two versions)`}`;
	return {
		refused: `${why}: ${isKeep ? "a keep rests on a full comparison, a script's count or the person" : `${kind === "next" ? "go on" : "drop"} rests on a look, a comparison, a peer, a script's count or the person`}`,
		next: gbenchLine(
			"compare",
			version?.address ?? `v:${variant}`,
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
export const basisOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	verdict: VerdictRecord,
): DecisionBasis =>
	verdict.restsOn ?? {
		on: "recorded",
		judged: recordedJudge(context, experiment, verdict.variant),
	};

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
		restsOn: judgment,
		...(beside === undefined ? {} : { comparison: beside }),
	};
}

/** In a decision's line. */
export function basisWords(basis: DecisionBasis): string {
	switch (basis.on) {
		case "comparison":
			return `${basis.look ? "a look, " : ""}compare:${basis.n}`;
		case "script":
			return `the script's count of ${basis.check}, ${basis.count} of ${basis.of}`;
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
