// Who judged a version (the compare spec §4): never the agent that wrote it. A decision rests on one of these judgments, and
// is refused without; what was decided before that was asked is read as it was.
import {
	DECISION_WORDS,
	type DecisionBasis,
	type Finding,
	NO_OTHER_JUDGE,
	recordedWords,
	STANDING_WORDS,
	type VerdictKind,
	type VersionJudgment,
	type VersionKey,
	versionWords,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import {
	type ComparisonRecord,
	type ExperimentRecord,
	sidePicked,
	type VerdictRecord,
} from "../records";
import {
	confirmationOf,
	startOf,
	waitsForKeep,
} from "./experiment-confirmation";
import { referenceOf } from "./experiment-reference";
import type { ExperimentContext } from "./experiment-rounds";
import { olderRubricOf } from "./experiment-rubric";
import {
	criteriaOf,
	type HeldVersion,
	ORIGINAL,
	versionOfVariant,
} from "./experiment-versions";
import { gradesByVariantOf } from "./round-grades";

/** What scripts counted on a version's answers, per check of the rubric. */
export function countsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
): { name: string; by: string; count: number; of: number }[] {
	const marks = gradesByVariantOf(context, experiment);
	return (experiment.rubrics.at(-1)?.checks ?? []).flatMap(({ name, by }) => {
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

type Compared = VersionJudgment & { on: "comparison" };

/** What each finished comparison found of a version, the newest last; the judge's own check left out. */
const comparedOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	{ key }: HeldVersion,
): Compared[] =>
	context.records.comparisons.of(experiment.id).flatMap((each): Compared[] => {
		const { id: n, a, b, setup } = each;
		const found = foundOf(each, key);
		if (!found || setup.kind === "selfCheck" || (a !== key && b !== key))
			return [];
		const look = setup.kind === "look" ? { look: true as const } : {};
		const outside = setup.imported ? { imported: true as const } : {};
		const rubric = olderRubricOf(experiment, each);
		const older = rubric ? { rubric } : {};
		const against = a === key ? b : a;
		return [
			{ on: "comparison", n, ...look, against, found, ...older, ...outside },
		];
	});

/** The human's own picks for a version against another, of each comparison they judged to the end, the newest last. */
const pickedOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	{ key }: HeldVersion,
): (VersionJudgment & { on: "human" })[] =>
	context.records.comparisons
		.of(experiment.id)
		.flatMap(({ id: n, a, b, setup: { calibration } }) => {
			if (!calibration?.finishedAt || (a !== key && b !== key)) return [];
			const sides = calibration.pairs.map(sidePicked);
			const count = (side: string) =>
				sides.filter((each) => each === side).length;
			const [won, lost] = a === key ? ["a", "b"] : ["b", "a"];
			const picks = {
				n,
				won: count(won),
				lost: count(lost),
				tied: count("tie"),
			};
			return [{ on: "human" as const, picks }];
		});

/** The newest full one with what a version is measured from, whatever was named the baseline. */
const fromStartOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
): Compared | undefined => {
	const start = startOf(context, experiment);
	return comparedOf(context, experiment, version).findLast(
		(each) => !each.look && each.against === start,
	);
};

/** That one beside a keep, unless the keep rests on it or its own words name it. */
export function besideKeep(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
	basis: DecisionBasis,
): Compared | undefined {
	const full = fromStartOf(context, experiment, version);
	const { by = [] } = confirmationOf(context, experiment, version.key) ?? {};
	const said = basis.on === "comparison" ? [basis, ...by] : by;
	return said.some(({ n }) => n === full?.n) ? undefined : full;
}

/** What a keep is measured by: the baseline; for that one itself, what it is measured from. */
const rivalOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	key: VersionKey,
): VersionKey => {
	const { version } = referenceOf(context, experiment);
	return version === key ? startOf(context, experiment) : version;
};

/** Every judgment a version has from another than its author, the strongest first. */
export function judgmentsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
): VersionJudgment[] {
	const { records } = context;
	const rival = rivalOf(context, experiment, version.key);
	const compared = comparedOf(context, experiment, version);
	const newest = (isLook: boolean) => {
		const held = compared.filter((each) => !!each.look === isLook);
		return held.findLast((each) => each.against === rival) ?? held.at(-1);
	};
	const [full, look] = [newest(false), newest(true)];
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
		// a judge's newest reading first, a look too: a keep passes over it
		...[full, look]
			.flatMap((each) => each ?? [])
			.sort((one, other) => other.n - one.n),
		...pickedOf(context, experiment, version).slice(-1),
		...countsOf(context, experiment, version).map(({ name, count, of }) => ({
			on: "script" as const,
			check: name,
			count,
			of,
		})),
		...[...new Set(peers)].map((by) => ({ on: "peer" as const, by })),
		...(isSilent ? [{ on: "no answer" as const }] : []),
	];
}

/** The one condition (the human, 2026-12-14): what each kind of decision can rest on. */
const canRest = (kind: VerdictKind, judgment: VersionJudgment): boolean => {
	switch (judgment.on) {
		case "human":
			// their picks speak for a keep only when they chose it
			return (
				kind !== "keep" ||
				!judgment.picks ||
				judgment.picks.won > judgment.picks.lost
			);
		case "script":
			return true;
		case "comparison":
			return (
				kind !== "keep" ||
				!(judgment.look || judgment.rubric || judgment.imported)
			);
		case "peer":
			return kind !== "keep";
		case "no answer":
			return kind === "drop";
	}
};

/** Versions a comparison set against another, the original aside: the more, the likelier one looks better by luck. */
export const versionsCompared = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): number =>
	new Set(
		context.records.comparisons
			.of(experiment.id)
			.filter((each) => each.ended && each.setup.kind !== "selfCheck")
			.flatMap(({ a, b }) => [a, b])
			.filter((key) => key !== ORIGINAL),
	).size;

/** Said where a keep is asked for; nothing at one version. */
export const luckWords = (compared: number): string[] =>
	compared > 1
		? [
				`${compared} versions compared; about 1 in 40 looks better on its targets by luck alone`,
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
	const isKeep = kind === "keep";
	const rival = rivalOf(context, experiment, version?.key ?? "");
	// a win over another version is no ground for a keep
	const ground = held.filter(
		(each) => !isKeep || each.on !== "comparison" || each.against === rival,
	);
	// the baseline is the agent's to name, the start is not: a loss to either is the human's to overrule
	const start = version && fromStartOf(context, experiment, version);
	const lost = [...ground, ...(start ? [start] : [])].find(
		(each) =>
			each.on === "comparison" &&
			!each.look &&
			!each.rubric &&
			each.found === "worse",
	);
	if (version && !asked.isHumans) {
		const waits = waitsForKeep(context, experiment, version, kind);
		if (waits) return waits;
		if (isKeep && lost) {
			// the refusal names what it rests on: the evidence, its targets first (criterion-verdicts#D3)
			const evidence =
				"n" in lost
					? context.records.comparisons.get(lost.n)?.setup.evidenceLine
					: undefined;
			return {
				refused: `${basisWords(lost)}${evidence ? ` (${evidence})` : ""}: only the human can keep it`,
				next: [gbenchLine("show", `compare:${"n" in lost ? lost.n : ""}`)],
			};
		}
	}
	const all = [
		...ground,
		...(asked.isHumans ? [{ on: "human" as const }] : []),
	].filter((each) => canRest(kind, each) && !(isKeep && each === lost));
	const judgment = all.find(
		(each) =>
			// their words on a keep are what it rests on
			(on === undefined &&
				(!isKeep || !asked.isHumans || each.on === "human")) ||
			(each.on === "script" ? `check:${each.check}` : each.on) === on,
	);
	if (judgment) return { judgment };
	const older = ground.find((each) => each.on === "comparison" && !each.look);
	if (isKeep && version && older?.on === "comparison" && older.rubric)
		return {
			refused: `${basisWords(older)}, and another holds now: a keep rests on the rubric in force, or on the human's word`,
			next: [gbenchLine("compare", version.address, "--again")],
		};
	const known = recordedJudge(context, experiment, variant);
	const why = on
		? `nothing to rest on by --on ${on}`
		: ground.length < held.length
			? `it was compared, but not with the baseline, ${versionWords(rival)}`
			: `no one but its author has judged it${known === NO_OTHER_JUDGE ? "" : ` (${known}: no pick between two versions)`}`;
	return {
		refused: `${why}: ${isKeep ? "a keep rests on a full comparison with the baseline, a check or the human" : `${saidKind(kind)} rests on a pilot, a comparison, a peer, a check or the human`}`,
		// good in one sentence is nothing a judge can grade by: the rubric comes first
		next: [
			criteriaOf(experiment.rubrics.at(-1)).length
				? gbenchLine(
						"compare",
						version?.address ?? `v:${variant}`,
						...(isKeep ? [] : ["--pairs", "1"]),
					)
				: gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>"),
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
): DecisionBasis => {
	const { restsOn, variant } = verdict;
	const version = versionOfVariant(context, experiment, variant);
	const compared = version ? comparedOf(context, experiment, version) : [];
	// decided before any comparison: one imported since of the version is what was judged
	const imported = compared.findLast((each) => each.imported);
	if (!restsOn && imported) return imported;
	if (!restsOn)
		return {
			on: "recorded",
			judged: recordedJudge(context, experiment, variant),
		};
	if (restsOn.on !== "comparison" || restsOn.against) return restsOn;
	// one filed before it said against whom
	return compared.find(({ n }) => n === restsOn.n) ?? restsOn;
};

/** The basis as a decision's row keeps it, with the comparison it stands beside whatever it rests on. */
export function restedOn(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	variant: string,
	judgment: VersionJudgment,
): Pick<VerdictRecord, "restsOn" | "comparison"> {
	const version = versionOfVariant(context, experiment, variant);
	const beside = [
		judgment,
		...(version ? judgmentsOf(context, experiment, version) : []),
	].flatMap((each) => (each.on === "comparison" ? [each.n] : []))[0];
	return {
		restsOn: judgment,
		...(beside === undefined ? {} : { comparison: beside }),
	};
}

/** As it is printed; typed, it is `continue` (`go-on` of old), in the records `next`. */
export const saidKind = (kind: VerdictKind): string =>
	kind === "next" ? DECISION_WORDS["go on"] : kind;

/** In a decision's line. */
export function basisWords(basis: DecisionBasis): string {
	switch (basis.on) {
		case "comparison":
			return `${basis.look ? "pilot " : basis.imported ? "an imported comparison, " : ""}compare:${basis.n} against ${versionWords(basis.against)}, ${STANDING_WORDS[basis.found]}${basis.rubric ? `, under rubric ${basis.rubric}` : ""}`;
		case "script":
			return `check ${basis.check}, ${basis.count} of ${basis.of}`;
		case "peer":
			return `${basis.by}'s decision`;
		case "human":
			return basis.picks
				? `the human's own picks of compare:${basis.picks.n}, ${basis.picks.won} for it and ${basis.picks.lost} against`
				: "the human";
		case "no answer":
			return "its failed samples: the API never gave an output";
		case "recorded":
			return recordedWords(basis.judged);
	}
}
