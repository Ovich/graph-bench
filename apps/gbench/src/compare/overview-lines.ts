// An experiment as the page shows it, in lines for the agent: the same names, in the same order. Its counts, the baseline,
// what waits for the human, then the comparisons a line each and the versions a line each, the newest first.
import {
	type Comparison,
	casesOutOf,
	DECISION_WORDS,
	type ExperimentComparisons,
	type ExperimentVersion,
	FINDING_WORDS,
	type KeepConfirmation,
	keepWords,
	NO_OTHER_JUDGE,
	type Rubric,
	recordedWords,
	sharePercent,
	signedGrade,
	type VersionDecision,
	type VersionKey,
} from "@graph-bench/contracts";
import { basisWords, ORIGINAL } from "../experiment";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";

/** `original`, or `v12`. */
export const numberOf = (
	held: ExperimentComparisons,
	key: VersionKey,
): string => {
	if (key === ORIGINAL) return ORIGINAL;
	const n = held.versions.find((version) => version.key === key)?.number;
	return n === undefined ? "v…" : `v${n}`;
};
/** `v12 "dates as list"`, or `the original`. */
export const labelOf = (held: ExperimentComparisons, key: VersionKey) => {
	const version = held.versions.find((each) => each.key === key);
	return !version || version.number === undefined
		? "the original"
		: `v${version.number} "${version.name}"`;
};

export const decisionOf = (held: ExperimentComparisons, key: VersionKey) =>
	held.decisions.findLast((decision) => decision.version === key);

const DONE = { keep: "kept", drop: "dropped", "go on": "continue" } as const;
/** `keep? human`, `dropped agent`: what was decided, and by whom. */
export const decidedWords = (decision: VersionDecision): string =>
	`${decision.waits ? `${DECISION_WORDS[decision.kind]}?` : DONE[decision.kind]} ${decision.waits || decision.humanWords ? "human" : "agent"}`;

/** `correcting · 4 left`, `judging 2/3`, `pilot, leans improved`, `improved`, `self-check`. */
export function verdictWords(comparison: Comparison): string {
	const { calibration, numbers, kind, judges } = comparison;
	if (calibration && !calibration.found) {
		const left = calibration.judged.of - calibration.judged.count;
		return left ? `correcting · ${left} left` : "all picked: finish";
	}
	if (!numbers) return `judging ${judges.count}/${judges.of}`;
	if (kind === "selfCheck") return "self-check";
	return kind === "look"
		? `pilot, ${FINDING_WORDS[numbers.found]}`
		: FINDING_WORDS[numbers.found];
}

/** `3 judges`, `3 + human`, `imported`. */
const judgesWord = ({ judges, calibration, imported }: Comparison) =>
	imported
		? "imported"
		: calibration?.found
			? `${judges.of} + human`
			: plural(judges.of, "judge");

/** What most comparisons need not say. */
const unusualOf = (comparison: Comparison, inForce: number | undefined) =>
	[
		comparison.numbers && casesOutOf(comparison),
		comparison.failed.a + comparison.failed.b > 0 &&
			`${comparison.failed.a + comparison.failed.b} failed`,
		comparison.leftOut &&
			`${comparison.leftOut.a + comparison.leftOut.b} left out`,
		comparison.again && "judged again",
		comparison.fresh && "fresh samples",
		inForce !== undefined &&
			comparison.rubric < inForce &&
			`rubric ${comparison.rubric}`,
	].filter(Boolean);

/** The decision that stands on a comparison: filed on it, or an old one on the imported comparison of its version. */
const decisionOn = (held: ExperimentComparisons, comparison: Comparison) =>
	held.decisions.findLast(
		(decision) =>
			decision.comparison === comparison.n ||
			(decision.comparison === undefined &&
				comparison.kind === "imported" &&
				comparison.a === decision.version),
	);

/** A comparison's row, as the page draws it. */
export function comparisonRow(
	held: ExperimentComparisons,
	comparison: Comparison,
): string {
	const { n, a, b, kind, numbers } = comparison;
	const inForce = held.rubrics.at(-1)?.n;
	const decision = decisionOn(held, comparison);
	const isSelf = kind === "selfCheck";
	const pairs =
		numbers && numbers.pairs.won + numbers.pairs.lost + numbers.pairs.tied;
	const cells = [
		`compare:${n}`,
		`${numberOf(held, a)} vs ${isSelf ? "itself" : numberOf(held, b)}`,
		verdictWords(comparison),
		isSelf
			? numbers?.consistency &&
				`consistency ${sharePercent(numbers.consistency.count / numbers.consistency.of)} %`
			: numbers?.grades && `Δ ${signedGrade(numbers.grades.value)}`,
		!isSelf &&
			numbers &&
			`win rate ${sharePercent(numbers.share.value)} % (${sharePercent(numbers.share.low)}–${sharePercent(numbers.share.high)})`,
		!isSelf && pairs && `${pairs} pairs`,
		numbers && judgesWord(comparison),
		decision && decidedWords(decision),
		unusualOf(comparison, inForce).join(", "),
	];
	return `  ${cells.filter(Boolean).join("  ")}`;
}

/** Its newest comparison as the challenger under the newest rubric that judged it, a whole one before a pilot. */
export function newestOf(
	held: ExperimentComparisons,
	key: VersionKey,
): Comparison | undefined {
	const met = held.comparisons.filter(
		(each) =>
			each.a === key &&
			each.numbers &&
			each.kind !== "selfCheck" &&
			!each.fromStart,
	);
	const rubric = Math.max(...met.map((each) => each.rubric));
	const under = met.filter((each) => each.rubric === rubric);
	return under.find((each) => each.kind === "full") ?? under[0];
}

/** Who judged it, never the agent that wrote it; that its judges are out; or that nobody did. */
export function judgedWords(
	held: ExperimentComparisons,
	version: ExperimentVersion,
	isEnded: boolean,
): string {
	const read = held.comparisons
		.filter(
			({ a, b, kind, numbers }) =>
				numbers &&
				kind !== "selfCheck" &&
				(a === version.key || b === version.key),
		)
		.sort(
			(one, other) =>
				other.judges.of +
				(other.calibration?.found ? 100 : 0) -
				(one.judges.of + (one.calibration?.found ? 100 : 0)),
		)[0];
	if (read) return judgesWord(read);
	if (held.comparisons.some((each) => each.a === version.key && !each.numbers))
		return "judging";
	const { judged } = version;
	if (judged?.on === "peer") return `${judged.by}'s decision`;
	if (judged?.on === "recorded") return recordedWords(judged.judged);
	if (!isEnded) return "unjudged";
	return version.key === ORIGINAL ? "" : recordedWords(NO_OTHER_JUDGE);
}

/** A version's row, as the page draws it. */
export function versionRow(
	held: ExperimentComparisons,
	version: ExperimentVersion,
	isEnded: boolean,
): string {
	const newest = newestOf(held, version.key);
	const inForce = held.rubrics.at(-1)?.n;
	const decision = decisionOf(held, version.key);
	const step = newest?.numbers?.grades;
	const cells = [
		numberOf(held, version.key),
		newest &&
			`${step ? `Δ ${signedGrade(step.value)}${newest.numbers?.verdict === "not certain" ? " n.s." : ""} ` : ""}vs ${numberOf(held, newest.b)}${newest.rubric !== inForce ? `, rubric ${newest.rubric}` : ""}`,
		judgedWords(held, version, isEnded),
		held.comparisons.length > 0 &&
			`${version.answersJudged}/${version.answers} judged`,
		...version.checks.map(({ name, count, of }) => `${name} ${count}/${of}`),
		version.cost === null ? "cost unknown" : moneyText(version.cost),
		version.key === held.reference.version
			? "baseline"
			: decision && decidedWords(decision),
	];
	return `  ${cells.filter(Boolean).join("  ")}`;
}

/** `keep: clear +2 (compare:2 against the original, improved; …)`: a decision, its reason and what it rests on. */
export const decisionWords = (decision: VersionDecision): string =>
	`${DECISION_WORDS[decision.kind]}${decision.waits ? ", waits for the human's yes" : ""}: ${decision.words} (${basisWords(decision.basis)}${decision.start ? `; ${basisWords({ on: "comparison", ...decision.start })}` : ""})`;

/**
 * A keep's confirmation as it stands: the baseline's own in full; an earlier keep that another replaced, that it was,
 * unless it failed its confirmation: that stands until the human's word.
 */
export function keepStandWords(
	held: ExperimentComparisons,
	key: VersionKey,
	decision: VersionDecision,
): string | undefined {
	const { confirmation } = decision;
	if (!confirmation || decision.waits) return undefined;
	const isFailed = ["worse", "overruled"].includes(confirmation.state);
	// a later keep of another version replaced it
	const later = held.decisions.find(
		(each) =>
			each.kind === "keep" &&
			!each.waits &&
			each.version !== key &&
			each.at > decision.at,
	);
	return !later || isFailed
		? keepWords(labelOf(held, key), confirmation)
		: `${labelOf(held, key)}: kept, replaced by ${numberOf(held, later.version)}`;
}

/** Each keep's confirmation as it stands, the version's newest decision only: what is still to check, and what failed. */
export function confirmationLines(held: ExperimentComparisons): string[] {
	return held.versions.flatMap((version) => {
		const decision = decisionOf(held, version.key);
		// a keep the human has not said yes to is no keep yet: its question stands above
		const said = decision && keepStandWords(held, version.key, decision);
		return said ? [said] : [];
	});
}

/** `3 improved · 1 regressed · 4 inconclusive · 5 pilots`: how the finished ones ended, a self-check aside. */
export function tallyWords(held: ExperimentComparisons): string {
	const finished = held.comparisons.filter(
		(each) => each.numbers && each.kind !== "selfCheck",
	);
	const whole = finished.filter((each) => each.kind !== "look");
	const counts = (["better", "worse", "not certain"] as const).flatMap(
		(verdict) => {
			const count = whole.filter(
				(each) => each.numbers?.verdict === verdict,
			).length;
			return count ? [`${count} ${FINDING_WORDS[verdict]}`] : [];
		},
	);
	const pilots = finished.length - whole.length;
	return [...counts, ...(pilots ? [plural(pilots, "pilot")] : [])].join(" · ");
}

/** `baseline v7 "dates as list" · kept (compare:8), confirmed (compare:9)`: what every new version is compared with, and why. */
export function baselineLine(held: ExperimentComparisons): string {
	const { version, by } = held.reference;
	const decision = decisionOf(held, version);
	const how =
		by === "start"
			? "the start"
			: by === "against"
				? "named the baseline"
				: decision
					? `${decidedWords(decision)}${decision.comparison ? ` (compare:${decision.comparison})` : ""}${confirmationWords(decision.confirmation)}`
					: "kept";
	return `baseline ${labelOf(held, version)} · ${how}`;
}

/** `, confirmed (compare:9)`: its confirmation, by the comparison that told, never the one the keep rested on. */
const confirmationWords = (confirmation: KeepConfirmation | undefined) => {
	if (!confirmation) return "";
	const told =
		confirmation.state === "waiting" || confirmation.state === "unchecked"
			? undefined
			: confirmation.by.at(-1)?.n;
	return `, ${CONFIRMATION_WORDS[confirmation.state]}${told ? ` (compare:${told})` : ""}`;
};

export const CONFIRMATION_WORDS = {
	waiting: "unconfirmed",
	confirmed: "confirmed",
	"not settled": "unconfirmed, inconclusive",
	worse: "failed confirmation",
	overruled: "failed confirmation, kept by the human",
	unchecked: "unconfirmed, nothing can confirm it",
} as const;

/** Each version that was the baseline, in order, with the decision that made it so; the original first. */
function baselinesOf(held: ExperimentComparisons) {
	const keeps = held.decisions.filter(
		(each) => each.kind === "keep" && !each.waits,
	);
	return [
		{
			version: ORIGINAL as VersionKey,
			decision: undefined as VersionDecision | undefined,
		},
		...keeps.map((decision) => ({ version: decision.version, decision })),
	];
}

/** A comparison of the baseline, a line: with what, what it found, what came of it. */
const metLine = (
	held: ExperimentComparisons,
	comparison: Comparison,
	other: "a" | "b",
) => {
	const inForce = held.rubrics.at(-1)?.n;
	const decision = held.decisions.findLast(
		(each) => each.comparison === comparison.n,
	);
	const step = comparison.numbers?.grades;
	return `  ${other === "b" ? "vs " : ""}${numberOf(held, comparison[other])}  compare:${comparison.n}  ${verdictWords(comparison)}${step ? `  Δ ${signedGrade(step.value)}` : ""}${decision ? `  ${decidedWords(decision)}` : ""}${comparison.fresh ? "  fresh samples" : ""}${inForce !== undefined && comparison.rubric !== inForce ? `  rubric ${comparison.rubric}` : ""}`;
};

/** `show baseline`: why it is the one, how it came there, what was tried against it since, where it is weakest. */
export function baselineLines(held: ExperimentComparisons): string[] {
	const { version, at: since = "" } = held.reference;
	const path = baselinesOf(held);
	const decision = path.findLast((each) => each.version === version)?.decision;
	const confirmation = decision?.confirmation;
	const restsOnOf = (one: VersionDecision | undefined) =>
		one?.basis.on === "comparison" ? one.basis.n : one?.comparison;
	const why = held.comparisons.filter(({ n }) =>
		[
			restsOnOf(decision),
			confirmation?.older?.n,
			...(confirmation?.by ?? []).map((each) => each.n),
		].includes(n),
	);
	const challengers = held.comparisons.filter(
		({ b, kind, at, fromStart }) =>
			b === version && kind !== "selfCheck" && !fromStart && at > since,
	);
	const rubric = held.rubrics.at(-1);
	const graded = held.comparisons.find(
		({ a, b, kind, numbers, rubric: by }) =>
			kind === "full" &&
			numbers?.criteria.length &&
			by === rubric?.n &&
			(a === version || b === version),
	);
	const side = graded?.a === version ? "a" : "b";
	const [weakest] = [...(graded?.numbers?.criteria ?? [])].sort(
		(one, other) => one[side] - other[side],
	);
	/** The comparison a keep stands on: what it rests on, else the one it was filed on. */
	const restsOn = (decision: VersionDecision | undefined) => {
		const on = decision?.basis;
		return on?.on === "comparison" ? on.n : decision?.comparison;
	};
	const stepOf = (each: (typeof path)[number]) => {
		const step = held.comparisons.find(({ n }) => n === restsOn(each.decision));
		return `${numberOf(held, each.version)}${step?.numbers?.grades ? ` ${signedGrade(step.numbers.grades.value)}` : ""}${step && step.rubric !== rubric?.n ? ` rubric ${step.rubric}` : ""}`;
	};
	return [
		baselineLine(held),
		...(decision
			? [`"${decision.humanWords ?? decision.words}"`]
			: held.reference.by === "start"
				? ["the requests as recorded: nothing was kept yet"]
				: []),
		...(why.length
			? ["why:", ...why.map((each) => metLine(held, each, "b"))]
			: []),
		...(decision ? [`path: ${path.map(stepOf).join(" → ")}`] : []),
		...(challengers.length
			? ["challengers:", ...challengers.map((each) => metLine(held, each, "a"))]
			: ["challengers: none yet"]),
		...(graded && weakest
			? [
					`weakest: ${weakest.name} ${weakest[side].toFixed(1)} of 10, rubric ${graded.rubric}, in compare:${graded.n}`,
				]
			: []),
	];
}

/** `show '@exp' --rubrics`: each rubric as it came, whose and why, its words, what changed; the comparisons each judged. */
export function rubricLines(
	held: ExperimentComparisons,
	/** Each rubric's checks, by its number from 1. */
	checks: readonly {
		name: string;
		passesWhen: string;
		script?: string;
		guardrail?: true;
	}[][] = [],
): string[] {
	const one = (rubric: Rubric | Omit<Rubric, "n">, title: string) => {
		const scripts = "n" in rubric ? (checks[rubric.n - 1] ?? []) : [];
		const changes = rubric.changes;
		const changed = changes
			? [
					changes.added.length && `added ${changes.added.join(", ")}`,
					changes.dropped.length && `dropped ${changes.dropped.join(", ")}`,
					changes.reworded.length && `reworded ${changes.reworded.join(", ")}`,
					...(changes.regraded ?? []),
				].filter(Boolean)
			: [];
		const judged =
			"n" in rubric
				? held.comparisons
						.filter((each) => each.rubric === rubric.n)
						.map((each) => each.n)
						.reverse()
				: [];
		return [
			`${title} · ${rubric.at.slice(0, 16).replace("T", " ")}${rubric.why ? ` · proposed by the agent: ${rubric.why}` : "n" in rubric && rubric.n === 1 && !rubric.changes ? " · the mandate's" : " · asked by the human"}${rubric.humanWords ? ` · the human: "${rubric.humanWords}"` : ""}`,
			...(changed.length ? [`  ${changed.join(" · ")}`] : []),
			...rubric.criteria.map(
				({ name, asks, guardrail }) => `  ${name}: ${asks}${guardrail ? " (guardrail)" : ""}`,
			),
			...scripts.map(
				({ name, passesWhen, script, guardrail }) =>
					`  ${name}: ${passesWhen} (${[script ? `script ${script}` : "a check", ...(guardrail ? ["guardrail"] : [])].join(", ")})`,
			),
			...(rubric.judge ? [`  judge instructions: ${rubric.judge}`] : []),
			...(judged.length
				? [`  judged: ${judged.map((n) => `compare:${n}`).join(", ")}`]
				: []),
		];
	};
	return [
		...held.rubrics.flatMap((rubric, at) =>
			one(
				rubric,
				`rubric ${rubric.n}${at === held.rubrics.length - 1 ? ", in force" : ""}`,
			),
		),
		...(held.rubricProposed
			? one(held.rubricProposed, "proposed, waits for the human")
			: []),
	];
}

/**
 * `show '@exp'`'s part from the comparisons, in the page's order: the counts, the tally, the baseline, then the comparisons
 * and the versions a line each, the newest first. What waits for the human stands above, said by the experiment.
 */
export function overviewLines(
	held: ExperimentComparisons,
	facts: {
		failed: number;
		isEnded: boolean;
		cases: { tried: number; of: number };
	},
): { counts: string[]; lists: string[] } {
	const samples = held.versions.reduce((sum, each) => sum + each.answers, 0);
	const numbered = held.versions.filter((each) => each.number !== undefined);
	const tally = tallyWords(held);
	const rows = [...held.comparisons].sort((one, other) =>
		one.at < other.at ? 1 : -1,
	);
	const earlier = held.decisions.filter(
		(decision) =>
			decision.comparison === undefined &&
			!held.comparisons.some(
				(each) => each.kind === "imported" && each.a === decision.version,
			) &&
			decisionOf(held, decision.version) === decision,
	);
	const versions = [...held.versions].sort((one, other) =>
		one.at < other.at ? 1 : -1,
	);
	return {
		counts: [
			[
				`${plural(numbered.length, "version")} on up to ${plural(facts.cases.tried, "case")} each`,
				plural(samples, "sample"),
				facts.failed ? `${facts.failed} failed` : "",
			]
				.filter(Boolean)
				.join(" · "),
			...(tally ? [`comparisons: ${tally}`] : []),
			baselineLine(held),
			...confirmationLines(held),
		],
		lists: [
			`comparisons, newest first:${rows.length ? "" : " none yet"}`,
			...rows.map((each) => comparisonRow(held, each)),
			...(earlier.length
				? [
						`  ${plural(earlier.length, "earlier decision")} without comparison: ${earlier.map((each) => `${numberOf(held, each.version)} ${decidedWords(each)}`).join(", ")}`,
					]
				: []),
			`versions, newest first:${versions.length ? "" : " none sent yet"}`,
			...versions.map((each) => versionRow(held, each, facts.isEnded)),
		],
	};
}
