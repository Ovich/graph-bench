// A version opened, as the page's pane says it: its head, what was decided on it and the peers' opinions, its diff against
// the version it was compared with (or the one asked), its checks, what it was compared with, then its cases a line each.
import {
	DECISION_WORDS,
	type ExperimentComparisons,
	type VersionKey,
} from "@graph-bench/contracts";
import {
	type ExperimentContext,
	type HeldVersion,
	ORIGINAL,
} from "../experiment";
import { Lab, type LabReadContext } from "../lab";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import type { ExperimentRecord } from "../records";
import {
	decidedWords,
	decisionOf,
	decisionWords,
	judgedWords,
	keepStandWords,
	labelOf,
	newestOf,
	numberOf,
	stoppedOrJudging,
} from "./overview-lines";

/** The version the diff is against: the one it was compared with last, else what it was made from, else the original. */
export function againstOf(
	held: ExperimentComparisons,
	key: VersionKey,
	typed: string | undefined,
	versions: ReadonlyMap<VersionKey, HeldVersion>,
): HeldVersion | string {
	const version = held.versions.find((each) => each.key === key);
	const byAddress = (address: string) =>
		[...versions.values()].find((each) => each.address === address);
	if (typed === "parent") {
		const from = version?.from;
		return (
			(from && versions.get(from)) || "it was made from no version on record"
		);
	}
	if (typed !== undefined)
		return (
			byAddress(typed) ??
			`no ${typed}: --diff takes ${diffChoices(versions, key).join(", ")}`
		);
	const other = newestOf(held, key)?.b ?? version?.from ?? ORIGINAL;
	return (
		versions.get(other) ?? versions.get(ORIGINAL) ?? "nothing to set it against"
	);
}

/** What `--diff` takes for this version: original, parent, then each other version on record, by number (v2-F6). */
export function diffChoices(
	versions: ReadonlyMap<VersionKey, HeldVersion>,
	key: VersionKey,
): string[] {
	const others = [...versions.values()]
		.filter((each) => each.key !== key && each.key !== ORIGINAL)
		.map((each) => each.address);
	return [ORIGINAL, "parent", ...others];
}

/** The two on one case both have, file by file; none where they share no case. */
export function versionDiff(
	context: ExperimentContext & LabReadContext,
	version: HeldVersion,
	against: HeldVersion,
): { case?: string; lines: string[] } {
	const shared = [...version.cases.keys()].find((each) =>
		against.cases.has(each),
	);
	const [mine, theirs] = [version, against].map((each) =>
		shared === undefined ? undefined : each.cases.get(shared)?.name,
	);
	const lines =
		mine && theirs ? Lab.requestDiff(context, theirs, mine) : undefined;
	if (shared === undefined) return { lines: [] };
	// a case both have whose requests could not be read is not a case they do not share
	if (!lines)
		return {
			case: shared,
			lines: [`its request on ${shared} could not be read on one side`],
		};
	return { case: shared, lines: lines.length ? lines : ["no change"] };
}

/** `v12 "dates as list" · made from v7 · 21 cases · 63 samples · $0.31 · 3 judges · 42/63 judged · dates 20/21`. */
function headLine(
	held: ExperimentComparisons,
	key: VersionKey,
	isEnded: boolean,
): string {
	const version = held.versions.find((each) => each.key === key);
	if (!version) return labelOf(held, key);
	return [
		`${key === held.reference.version ? "baseline " : ""}${labelOf(held, key)}`,
		version.from && `made from ${numberOf(held, version.from)}`,
		plural(version.cases, "case"),
		plural(version.answers, "sample"),
		version.cost === null ? "cost unknown" : moneyText(version.cost),
		judgedWords(held, version, isEnded),
		held.comparisons.length > 0 &&
			`${version.answersJudged}/${version.answers} judged`,
		...version.checks.map(({ name, count, of }) => `${name} ${count}/${of}`),
	]
		.filter(Boolean)
		.join(" · ");
}

/**
 * `compared:`, then a line per comparison: `  with original: v6 better on clear 77 % (59–95) · same on plain (compare:49)`.
 * The evidence is said of the comparison's `a`, so `a` is its subject, whichever of the two this version is (v2-F5).
 */
function comparedLines(held: ExperimentComparisons, key: VersionKey): string[] {
	const met = held.comparisons.filter(
		(each) => each.kind !== "selfCheck" && (each.a === key || each.b === key),
	);
	if (met.length === 0) return [];
	const stood = (each: (typeof met)[number]) => {
		const { numbers, kind } = each;
		if (!numbers) return each.stopped ? stoppedOrJudging(each) : "judging";
		if (kind === "look") return "pilot";
		return `${numberOf(held, each.a)} ${numbers.evidenceLine}`;
	};
	return [
		"compared:",
		...met.map(
			(each) =>
				`  with ${numberOf(held, each.a === key ? each.b : each.a)}: ${stood(each)} (compare:${each.n})`,
		),
	];
}

/** Its cases, a line each: the request, its samples answered and failed, its cost. */
function caseLines(context: ExperimentContext, version: HeldVersion): string[] {
	return [
		`cases, ${plural(version.cases.size, "case")}; one case's samples: gbench show ${version.address}/<case>`,
		...[...version.cases].map(([of, variant]) => {
			const tries = context.records.tries
				.ofVariant(variant.name)
				.filter((each) => each.kind === "try");
			const count = (status: string) =>
				tries.filter((each) => each.status === status).length;
			const cost = tries.reduce((sum, each) => sum + (each.cost ?? 0), 0);
			return `  ${of}  v:${variant.name}${variant.lab === of ? "" : ` (lab ${variant.lab})`}  ${count("answered")} answered${count("failed") ? `, ${count("failed")} failed` : ""}  ${moneyText(cost)}`;
		}),
	];
}

/** `show v12`: the version as the page opens it. */
export function versionLines(
	context: ExperimentContext & LabReadContext,
	experiment: ExperimentRecord,
	held: ExperimentComparisons,
	version: HeldVersion,
	against: HeldVersion,
	versions: ReadonlyMap<VersionKey, HeldVersion>,
): string[] {
	const decision = decisionOf(held, version.key);
	const isBaseline = version.key === held.reference.version;
	const opinions =
		held.versions.find((each) => each.key === version.key)?.opinions ?? [];
	const diff = versionDiff(context, version, against);
	return [
		headLine(held, version.key, experiment.ended !== undefined),
		...(decision
			? [
					`${decidedWords(decision)}${decision.humanWords ? `, the human: "${decision.humanWords}"` : ""}`,
					`  ${decisionWords(decision)}`,
					...(keepStandWords(held, version.key, decision)
						? [`  ${keepStandWords(held, version.key, decision)}`]
						: []),
				]
			: []),
		...(isBaseline ? ["the baseline: gbench show baseline"] : []),
		...opinions.map(
			(opinion) =>
				`peer ${opinion.by}: ${DECISION_WORDS[opinion.kind]}, "${opinion.words}"`,
		),
		...comparedLines(held, version.key),
		...(version.key === against.key
			? []
			: [
					`diff against ${against.address}${diff.case ? `, on ${diff.case}` : ""} (--diff ${diffChoices(versions, version.key).join("|")} for another):`,
					...(diff.lines.length
						? diff.lines.map((line) => `  ${line}`)
						: ["  they share no case"]),
				]),
		...caseLines(context, version),
	];
}
