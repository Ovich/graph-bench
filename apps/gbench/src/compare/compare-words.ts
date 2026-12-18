// What a finished comparison says in the CLI: each criterion's evidence (criterion-verdicts#D1), and what a judge may
// have leaned to; a keep standing on either side; then the one command that follows.
import {
	type Comparison,
	type Count,
	casesOutOf,
	dollarsText,
	EXIT,
	type ExperimentComparisons,
	sharePercent,
	type VerbAnswer,
	type VersionKey,
} from "@graph-bench/contracts";
import {
	Experiment,
	type ExperimentContext,
	type HeldVersion,
} from "../experiment";
import type { LabReadContext } from "../lab";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf } from "../lib/verb-answers";
import type { ComparisonRecord, ExperimentRecord } from "../records";
import { calibrationNext } from "./calibration";
import { comparisonsIn } from "./compare-overview";
import { comparisonOf, namesOf } from "./compare-reads";
import { CAVEAT_WORDS, evidenceRows, retestLines } from "./evidence-words";
import { CONFIRMATION_WORDS, decisionOf, numberOf } from "./overview-lines";
import { paneOf } from "./pane-lines";

const outOf = ({ count, of }: Count): string => `${sharePercent(count / of)} %`;
function foundWords(said: Comparison): string {
	const { kind, numbers } = said;
	if (kind === "selfCheck") return "self-check of the judge";
	if (!numbers) return "nothing to say";
	const on = casesOutOf(said);
	const found = `${numbers.evidenceLine}${on ? `, on ${on}` : ""}${numbers.caveat ? `; read with care: ${CAVEAT_WORDS[numbers.caveat]}` : ""}`;
	if (kind === "imported")
		return `${found}, imported · judged outside the bench · ${said.imported?.judge}${said.imported?.blind ? ", blind" : ""}`;
	return kind === "look" ? `pilot, ${found}` : found;
}

/** The comparisons of the same two before it: evidence found at the third try says less. */
const repeatLines = ({ earlier = [] }: Comparison): string[] =>
	earlier.length
		? [
				`comparison ${earlier.length + 1} of these two: before it ${earlier.map(({ n }) => `compare:${n}`).join(", ")}`,
			]
		: [];

/** Its figures, a line each. */
function numberLines(
	said: Comparison,
	names: { a: string; b: string },
	judge: string | undefined,
) {
	const { numbers, kind } = said;
	if (!numbers) return ["no judge gave a pick: nothing to say"];
	const { cases, pairs, criteria, longer, second, evidence } = numbers;
	const leans = [
		...(longer
			? [`length bias ${outOf(longer)} (wins of the longer reply)`]
			: []),
		...(second
			? [`position bias ${outOf(second)} (wins of the one shown second)`]
			: []),
	];
	const bias = leans.length ? `${leans.join(", ")}; 50 is none` : "";
	const size = `${plural(cases, "case")}${pairs.noPick ? `, ${pairs.noPick} pairs without a pick` : ""}`;
	if (kind === "selfCheck")
		return [
			`self-check, a version against itself${numbers.identicalCases ? ` (${numbers.identicalCases} identical cases, ties)` : ""}: ${numbers.evidenceLine}${numbers.consistency ? ` · pairwise consistency ${outOf(numbers.consistency)}, ${numbers.consistency.count} of ${numbers.consistency.of} picks: the same pick when a pair is shown both ways round, 70 to 90 % is usual` : ""}${bias ? `; ${bias}` : ""}`,
			...retestLines(said),
		];
	return [
		`per criterion, win rate for ${names.a} on cases, a tie as half, 50 is even; ${size}`,
		...evidenceRows(evidence),
		[
			`${said.imported ? `judged outside the bench, ${criteria.length ? "grades given" : "picks only"}${numbers.consistency ? `, consistency ${outOf(numbers.consistency)}` : ""}` : `${said.judges.of} ${said.judges.of === 1 ? "judge" : "judges"}`}${judge ? `, ${judge}` : ""}${said.replies ? `, ${said.replies}` : ""}${bias ? `: ${bias}` : ""}`,
			...(numbers.alike
				? [
						`win rate at equal length ${sharePercent(numbers.alike.share)} % (${numbers.alike.pairs} pairs)`,
					]
				: []),
			...(said.selfCheck
				? [
						`self-check compare:${said.selfCheck.n}: ${said.selfCheck.share === undefined ? "" : `win rate ${sharePercent(said.selfCheck.share)} %, `}consistency ${outOf(said.selfCheck)}`,
					]
				: []),
		].join("; "),
	];
}

/** The figures stand apart from what may have moved them. */
function noteLines(
	said: Comparison,
	names: { a: string; b: string },
): string[] {
	const { numbers, choseBy } = said;
	const failed = said.failed.a + said.failed.b;
	const { pickedTwice } = numbers ?? {};
	return [
		...(said.again
			? [
					`the samples of compare:${said.again} by rubric ${said.rubric}: its grades are not set against these`,
				]
			: []),
		...repeatLines(said),
		...(pickedTwice
			? [
					`${pickedTwice} pairs were picked twice, not the same: the first pick counts`,
				]
			: []),
		...(failed
			? [
					`${failed} failed, the API gave no output, and were left out: ${said.failed.a} and ${said.failed.b}`,
				]
			: []),
		...(choseBy
			? [
					`the samples of ${names[choseBy.side]} are those that chose it (compare:${choseBy.n}): its luck is in this`,
				]
			: []),
		...(said.messagesLeftOut
			? [
					said.sourced
						? `${said.messagesLeftOut} messages differ and were kept from the judges; your sources stand in on ${said.sourced.count} of ${said.sourced.of} cases`
						: `${said.messagesLeftOut} messages differ between the versions and were kept from the judges: if a fact is in them, give it with --sources`,
				]
			: []),
	];
}

/** `compare:<n>`, said and told what follows; its setup alone while judges are out. */
export function comparisonAnswer(
	context: ExperimentContext & LabReadContext,
	record: ComparisonRecord,
	/** `block: false`: no block for the human, as `show` prints it. */
	options: { block?: boolean } = {},
): VerbAnswer {
	const said = comparisonOf(context, record);
	const pane = record.ended ? paneOf(context, record) : undefined;
	const a = namesOf(context, record.experiment, record.a);
	const b = namesOf(context, record.experiment, record.b);
	const labels = { a: a.label, b: b.label };
	const experiment = context.records.experiments.get(record.experiment);
	const isReference =
		experiment &&
		Experiment.reference(context, experiment).version === record.b;
	const against =
		said.kind === "selfCheck"
			? ""
			: ` against ${isReference ? "the baseline, " : ""}${b.label}`;
	return {
		...answerOf(
			context,
			"compare",
			[
				`compare:${record.id}  ${a.label}${against}: ${record.ended ? foundWords(said) : `judges ${said.judges.count} of ${said.judges.of}`}`,
				...(said.leftOut
					? [
							`left out: ${said.leftOut.a} of ${a.label}, ${said.leftOut.b} of ${b.label}: ${said.leftOut.why.join("; ")}`,
						]
					: []),
				...(record.ended
					? [
							...numberLines(said, labels, record.setup.judge),
							...noteLines(said, labels),
						]
					: []),
			].join("\n"),
			record.ended
				? nextOf(context, record, said)
				: unfinishedNextOf(context, record),
			EXIT.done,
			{ ...said, names: { a: a.name, b: b.name } },
		),
		...(record.ended && pane
			? {
					// one layout: the pane `show compare:<n>` prints, what it says of a keep, the block for the human last
					text: [
						...pane,
						...(experiment && said.fromStart
							? keepLines(context, experiment, record)
							: []),
						...(experiment && options.block !== false
							? blockLines(context, experiment, record, said)
							: []),
					].join("\n"),
				}
			: {}),
		address: `gbench://${context.records.project.name}/compare:${record.id}`,
	};
}

/**
 * What the agent sends the human as it stands: the question where a keep is theirs to say, else the result. Nothing for a
 * pilot, for what confirms a keep (that has its own sentence), and while the human calibrates on it.
 */
function blockLines(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	record: ComparisonRecord,
	said: Comparison,
): string[] {
	const { numbers } = said;
	const versions = Experiment.versions(context, experiment);
	const [a, b] = [versions.get(record.a), versions.get(record.b)];
	if (!numbers || !a || !b || said.kind !== "full" || said.fromStart) return [];
	const { evidence, evidenceLine } = numbers;
	const isBaseline =
		Experiment.reference(context, experiment).version === b.key;
	const isAsked =
		isBaseline &&
		record.setup.found === "better" &&
		said.rubric === Experiment.rubrics(experiment).length;
	// a keep on this one is confirmed against its other side: fresh samples of the two
	const spent = Experiment.spent(context, experiment, a.key, b.key);
	const dollars = Experiment.draws(context, [a, b], spent).reduce(
		(sum, each) => sum + each.dollars,
		0,
	);
	// the checks, a program's pass or fail of each, as the pane's table gives them
	const held = comparisonsIn(context, experiment);
	const checksOf = (key: string) =>
		held.versions.find((version) => version.key === key)?.checks ?? [];
	const percent = ({ count, of }: Count) => Math.round((100 * count) / of);
	const checks = checksOf(a.key)
		.flatMap((check) => {
			const other = checksOf(b.key).find(({ name }) => name === check.name);
			return other
				? [
						`${check.name} ${check.count}/${check.of} vs ${other.count}/${other.of}${percent(check) === percent(other) ? "" : ` (${percent(other)} % → ${percent(check)} %)`}`,
					]
				: [];
		})
		.join(", ");
	const rows = {
		checks,
		change: a.name,
		unconfirmed:
			isAsked &&
			`fresh samples of both${dollars ? `, ~${dollarsText(dollars)}` : ""}`,
	};
	return [
		"for the human, as it stands:",
		`exp:${experiment.id}${isAsked ? ` · keep ${a.address}?` : ""}`,
		`${a.address} vs ${b.address}${isBaseline ? " (baseline)" : ""}   ${evidenceLine}`,
		...evidenceRows(evidence),
		...Object.entries(rows).flatMap(([name, row]) =>
			row ? [`${name.padEnd(12)}  ${row}`] : [],
		),
		`${Experiment.compared(context, experiment)} of ${plural([...Experiment.versions(context, experiment).values()].filter(({ number }) => number !== undefined).length, "version")} compared · compare:${record.id}`,
	];
}

/** What a kept version's comparison with the start says of its keep; that it says nothing, and why, when it falls short. */
function keepLines(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	record: ComparisonRecord,
): string[] {
	const short = Experiment.shortOfConfirming(context, experiment, record);
	const version = Experiment.versions(context, experiment).get(record.a);
	return [
		...(short ? [`it confirms nothing of the keep: ${short}`] : []),
		...(version ? Experiment.afterKeep(context, experiment, version).text : []),
	];
}

/**
 * What follows an unfinished comparison: the line that reads it; its experiment ended (stopped, v1-F26), the reopen
 * first, as compare refuses with no open experiment (v2-F16).
 */
export function unfinishedNextOf(
	context: ExperimentContext,
	record: ComparisonRecord,
): string[] {
	const isEnded = context.records.experiments.get(record.experiment)?.ended;
	return [
		...(isEnded
			? [gbenchLine("experiment", `exp:${record.experiment}`, "--reopen")]
			: []),
		readingLineOf(context, record),
	];
}

/** The line that reads a comparison, again and again until it is finished. */
export function readingLineOf(
	context: ExperimentContext,
	record: ComparisonRecord,
): string {
	const experiment = context.records.experiments.get(record.experiment);
	const versions = experiment
		? Experiment.versions(context, experiment)
		: new Map<string, HeldVersion>();
	return gbenchLine(
		"compare",
		...[record.a, record.b].flatMap((key) => versions.get(key)?.address ?? []),
		...(record.setup.kind === "look" ? ["--pairs", "1"] : []),
	);
}

/** What the verdict leads to: one decision, or the comparison it takes first. */
function nextOf(
	context: ExperimentContext,
	record: ComparisonRecord,
	said: Comparison,
): string[] {
	const experiment = context.records.experiments.get(record.experiment);
	const versions = experiment
		? Experiment.versions(context, experiment)
		: new Map<string, HeldVersion>();
	const version = versions.get(record.a);
	if (said.kind === "selfCheck" || !said.numbers || !version)
		return [
			(experiment && calibrationNext(context, experiment)) ??
				"gbench show '@exp'",
		];
	// the rubric changed since: its verdict is of what was asked before
	if (experiment && said.rubric < Experiment.rubrics(experiment).length)
		return [
			gbenchLine(
				"compare",
				...[record.a, record.b].flatMap(
					(key) => versions.get(key)?.address ?? [],
				),
				"--again",
			),
		];
	return decisionsOf(context, record, said);
}

/** The decisions a verdict leads to, the human's first where one waits. */
function decisionsOf(
	context: ExperimentContext,
	record: ComparisonRecord,
	said: Comparison,
): string[] {
	const experiment = context.records.experiments.get(record.experiment);
	const versions = experiment
		? Experiment.versions(context, experiment)
		: new Map<string, HeldVersion>();
	const version = versions.get(record.a);
	if (!version || !said.numbers) return ["gbench show '@exp'"];
	const decide = (kind: string) =>
		gbenchLine("decide", version.address, kind, "<reason>");
	// a decision on it that waits for the human: theirs is what comes next
	const waiting =
		experiment &&
		comparisonsIn(context, experiment).decisions.findLast(
			(each) => each.version === version.key,
		);
	if (waiting?.waits)
		return [
			gbenchLine(
				"decide",
				version.address,
				waiting.kind === "go on" ? "continue" : waiting.kind,
				"<reason>",
				"--agreed",
				"<their words>",
			),
		];
	const standing = record.setup.found;
	if (said.kind === "look" || said.kind === "imported") {
		const decisions =
			standing !== "worse" && standing !== "leans worse"
				? [decide("continue"), decide("drop")]
				: [decide("drop"), decide("continue")];
		// the whole comparison is for a keep; asked for with too few answers, what it lacks
		return record.setup.isThin
			? [
					...Experiment.draws(
						context,
						[record.b, record.a].flatMap((key) => versions.get(key) ?? []),
					).map(({ line }) => `${line} --missing`),
					gbenchLine("compare", version.address),
					...decisions,
				]
			: decisions;
	}
	if (said.fromStart && experiment) {
		const { next } = Experiment.afterKeep(context, experiment, version);
		return next.length ? next : ["gbench show '@exp'"];
	}
	// no targets: what it was made to improve is the agent's to name first, never guessed (criterion-verdicts#D3)
	const targetsFirst =
		experiment &&
		!Experiment.targetsOf(context, experiment.id, version.key).length
			? [
					gbenchLine(
						"experiment",
						"--version",
						version.address,
						"--targets",
						"<criterion>,<criterion>",
					),
				]
			: [];
	return standing === "better"
		? [decide("keep")]
		: standing === "worse"
			? [decide("drop")]
			: [...targetsFirst, decide("drop"), decide("continue")];
}

/**
 * A keep standing on either side of a compare, said first (v2-F13): `v7 kept on the person's word, unconfirmed; it rests
 * on no comparison`; and, when this line drew one, that it is the next step: `compare:50 drawn: the next step, v7 against
 * original under rubric 4`.
 */
export function keepStandsLines(
	held: ExperimentComparisons,
	sides: readonly VersionKey[],
	drawn: number | undefined,
): string[] {
	const kept = sides.flatMap((key) => {
		const decision = decisionOf(held, key);
		return decision?.kind === "keep" && !decision.waits ? [decision] : [];
	});
	const inForce = held.rubrics.at(-1)?.n;
	const [a, b] = sides.map((key) => numberOf(held, key));
	return [
		...kept.map((decision) => {
			const restsOn =
				decision.basis.on === "comparison"
					? decision.basis.n
					: decision.comparison;
			const who =
				decision.humanWords !== undefined
					? "on the person's word"
					: "by the agent";
			const confirmation = decision.confirmation
				? `, ${CONFIRMATION_WORDS[decision.confirmation.state]}`
				: "";
			return `${numberOf(held, decision.version)} kept ${who}${confirmation}; it rests on ${restsOn === undefined ? "no comparison" : `compare:${restsOn}`}`;
		}),
		...(drawn !== undefined && kept.length
			? [
					`compare:${drawn} drawn: the next step, ${a} against ${b}${inForce === undefined ? "" : ` under rubric ${inForce}`}`,
				]
			: []),
	];
}
