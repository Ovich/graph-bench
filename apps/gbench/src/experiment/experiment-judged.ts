// Who judged a version (the compare spec §4): never the agent that wrote it. A decision rests on one of these judgments, and
// is refused without; what was decided before that was asked is read as it was.
import {
	type DecisionBasis,
	type Finding,
	NO_OTHER_JUDGE,
	type VerdictKind,
	type VersionJudgment,
	type VersionKey,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import type {
	ComparisonRecord,
	ExperimentRecord,
	VerdictRecord,
} from "../records";
import { afterKeep } from "./experiment-draws";
import { confirmationOf, lastKept } from "./experiment-reference";
import type { ExperimentContext } from "./experiment-rounds";
import {
	type HeldVersion,
	ORIGINAL,
	versionOfVariant,
} from "./experiment-versions";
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

/** What a comparison found of either of its versions. */
export const foundOf = (
	{ a, setup }: ComparisonRecord,
	key: VersionKey,
): Finding | undefined =>
	a === key
		? setup.found
		: (setup.found?.replace(/better|worse/, (word) =>
				word === "better" ? "worse" : "better",
			) as Finding | undefined);

/** Every judgment a version has from another than its author, the strongest first. */
export function judgmentsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
): VersionJudgment[] {
	const { records } = context;
	const held = comparisonsOf(context, experiment, version);
	const newest = (kind: "full" | "look") => {
		const last = held.findLast((each) => each.setup.kind === kind);
		const found = last && foundOf(last, version.key);
		return found && { on: "comparison" as const, n: last.id, found };
	};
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
		...(full ? [full] : []),
		...countsOf(context, experiment, version).map(({ name, count, of }) => ({
			on: "script" as const,
			check: name,
			count,
			of,
		})),
		...(look ? [{ ...look, look: true as const }] : []),
		...[...new Set(peers)].map((by) => ({ on: "peer" as const, by })),
		...(isSilent ? [{ on: "no answer" as const }] : []),
	];
}

/** The one condition (the human, 2026-12-14): what each kind of decision can rest on. */
const canRest = (kind: VerdictKind, judgment: VersionJudgment): boolean => {
	switch (judgment.on) {
		case "human":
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

/**
 * The version kept last, while new answers have not borne it out: the next keep waits for that, or for the human's word. An
 * experiment of 15 versions, none better, shows a false "better" one time in four. Found worse on them, it was luck: only
 * the human keeps it or goes back.
 */
function waitsOnKept(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
	kind: VerdictKind,
): { refused: string; next: string[] } | undefined {
	const kept = lastKept(context, experiment);
	const isItself = kept?.key === version.key;
	if (!kept || (kind === "keep") === isItself) return undefined;
	const confirmed = confirmationOf(context, experiment, kept.key);
	if (confirmed === "waiting")
		return isItself
			? undefined
			: {
					refused: `${kept.label} is kept, not confirmed on new answers yet: that comes before the next keep, or the human's word (--agreed)`,
					next: afterKeep(context, experiment, kept).next,
				};
	return confirmed?.found === "worse"
		? {
				refused: `on new answers ${kept.label} is worse than the original (compare:${confirmed.n}): ask the human whether it stays or goes; until then no other is kept`,
				next: keepOrBack(kept),
			}
		: undefined;
}

/** The human's two ways out of a keep that new answers found worse. */
export const keepOrBack = ({ address }: HeldVersion): string[] =>
	["drop", "keep"].map((kind) =>
		gbenchLine(
			"decide",
			address,
			kind,
			"<reason>",
			"--agreed",
			"<their words>",
		),
	);

/** Versions a comparison set against another, the original aside: the more, the likelier one looks better by luck. */
export const versionsCompared = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): number =>
	new Set(
		context.records.comparisons
			.of(experiment.id)
			.filter((each) => each.ended && each.setup.kind !== "same")
			.flatMap(({ a, b }) => [a, b])
			.filter((key) => key !== ORIGINAL),
	).size;

/** Said where a keep is asked for; nothing at one version. */
export const luckWords = (compared: number): string[] =>
	compared > 1
		? [
				`${compared} versions compared; about 1 in 40 looks better by luck alone`,
			]
		: [];

/** What a decision rests on, or why it is refused and the command that gets it a judge. */
export function evidenceFor(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	asked: {
		variant: string;
		kind: VerdictKind;
		/** `--on`, as typed. */
		on?: string;
		isHumans: boolean;
	},
): { judgment: VersionJudgment } | { refused: string; next: string[] } {
	const { kind, on, variant } = asked;
	const version = versionOfVariant(context, experiment, variant);
	const held = version ? judgmentsOf(context, experiment, version) : [];
	const lost = held.find(
		(each) => each.on === "comparison" && !each.look && each.found === "worse",
	);
	if (version && !asked.isHumans) {
		if (kind === "keep" && lost?.on === "comparison")
			return {
				refused: `compare:${lost.n} found it worse: only the human can keep it`,
				next: [gbenchLine("show", `compare:${lost.n}`)],
			};
		const waits =
			(kind === "keep" || kind === "drop") &&
			waitsOnKept(context, experiment, version, kind);
		if (waits) return waits;
	}
	const all = [
		...held,
		...(asked.isHumans ? [{ on: "human" as const }] : []),
	].filter(
		(each) => canRest(kind, each) && !(kind === "keep" && each === lost),
	);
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
		refused: `${why}: ${isKeep ? "a keep rests on a full comparison, a script's count or the human" : `${kind === "next" ? "go on" : "drop"} rests on a look, a comparison, a peer, a script's count or the human`}`,
		next: [
			gbenchLine(
				"compare",
				version?.address ?? `v:${variant}`,
				...(isKeep ? [] : ["--pairs", "1"]),
			),
		],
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
			return `${basis.look ? "a look, " : ""}compare:${basis.n}, ${basis.found}`;
		case "script":
			return `the script's count of ${basis.check}, ${basis.count} of ${basis.of}`;
		case "peer":
			return `${basis.by}'s verdict`;
		case "human":
			return "the human";
		case "no answer":
			return "its failed sends: it never answered";
		case "recorded":
			return basis.judged;
	}
}
