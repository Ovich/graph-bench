// What a finished comparison says in the CLI: the verdict, the share, each difference with its interval, and what a judge
// may have leaned to; then the one command that follows.
import {
	type Comparison,
	type Count,
	casesOutOf,
	dollarsText,
	EXIT,
	FINDING_WORDS,
	type Finding,
	type GradeStep,
	type Interval,
	LEANS_FROM,
	sharePercent,
	signedGrade,
	type VerbAnswer,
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
import { correctionLines, correctionNext, untrustedWords } from "./corrections";
import { paneOf } from "./pane-lines";

const outOf = ({ count, of }: Count): string => `${sharePercent(count / of)} %`;
const between = ({ low, high }: Interval, sure = ""): string =>
	`(${signedGrade(low)} to ${signedGrade(high)}${sure})`;

/** Its interval is clear of 0, and too few cases differ for that to count. */
const isFewApart = ({ low, high, clear, differ }: GradeStep): boolean =>
	!clear && differ < 6 && (low > 0 || high < 0);

/** Why a share clear of even is no verdict. */
const OPEN_FOR = {
	"few cases": "fewer than 6 cases differ",
	"pairs without a pick": "too many pairs have no pick",
	"failed sends": "too many samples failed on one side",
	"samples left out": "too many samples of one side were left out",
	"worse on a guardrail": "the winner is worse on a guardrail",
} as const;

function foundWords(said: Comparison): string {
	const { kind, numbers } = said;
	if (kind === "selfCheck") return "self-check of the judge";
	if (!numbers) return "nothing to say";
	const on = casesOutOf(said);
	const found = `${FINDING_WORDS[numbers.found]}${on ? `, on ${on}` : ""}`;
	if (kind === "imported")
		return `${found}, imported · judged outside the bench · ${said.imported?.judge}${said.imported?.blind ? ", blind" : ""}`;
	return kind === "look"
		? `pilot, ${found}${numbers.found === "leans neither way" ? `: under ${sharePercent(LEANS_FROM)} % either way` : ""}`
		: `${found}${numbers.openFor ? `, for ${OPEN_FOR[numbers.openFor]}` : ""}`;
}

const earlierWords = (found: Finding, name = ""): string =>
	found.startsWith("leans")
		? `, pilot, ${FINDING_WORDS[found]}`
		: found === "not certain"
			? `, ${FINDING_WORDS[found]}`
			: `, ${name} ${FINDING_WORDS[found]}`;

/** The comparisons of the same two before it: a verdict found at the third try says less. */
const repeatLines = (
	{ earlier = [] }: Comparison,
	names: { a: string },
): string[] =>
	earlier.length
		? [
				`comparison ${earlier.length + 1} of these two: ${earlier.map(({ n, found }) => `compare:${n}${earlierWords(found, names.a.split(" ")[0])}`).join("; ")}`,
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
	const { share, cases, pairs, grades, criteria, longer, second } = numbers;
	const leans = [
		...(longer
			? [`length bias ${outOf(longer)} (wins of the longer reply)`]
			: []),
		...(second
			? [`position bias ${outOf(second)} (wins of the one shown second)`]
			: []),
	];
	const bias = leans.length ? `${leans.join(", ")}; 50 is none` : "";
	const size = `${pairs.won} W · ${pairs.lost} L · ${pairs.tied} T on ${plural(cases, "case")}${pairs.noPick ? `, ${pairs.noPick} without a pick` : ""}`;
	if (kind === "selfCheck")
		return [
			`self-check, a version against itself: win rate ${sharePercent(share.value)} %${numbers.identicalCases ? ` over ${plural(numbers.cases - numbers.identicalCases, "case")}; ${numbers.identicalCases} identical, not judged;` : ","} near 50 is good · consistency ${numbers.consistency ? `${outOf(numbers.consistency)}, ${numbers.consistency.count} of ${numbers.consistency.of} pairs` : "unknown"}: the same pick when a pair is shown both ways round, 70 to 90 % is usual${bias ? `; ${bias}` : ""}`,
		];
	const rows = [
		...(grades ? [{ name: "Δ grade", sure: "", ...grades }] : []),
		// several criteria, several chances of a false one: each is asked more
		...criteria.map((each) => ({
			...each,
			name: `  ${each.name}`,
			sure: ", 99 % CI",
		})),
	];
	const width = Math.max(0, ...rows.map(({ name }) => name.length));
	return [
		`win rate ${sharePercent(share.value)} % for ${names.a}, 95 % CI ${sharePercent(share.low)}–${sharePercent(share.high)}; by case, a tie as half, 50 is even. ${size}`,
		...rows.map(
			(each) =>
				`${each.name.padEnd(width)}  ${signedGrade(each.value)}  ${between(each, each.sure).padEnd(15)}  ${each.a.toFixed(1)} vs ${each.b.toFixed(1)}${numbers.equal ? " where they differ" : ""}${each.cases < cases ? `, ${each.cases} cases graded` : ""}${isFewApart(each) ? `, only ${plural(each.differ, "case")} differ: inconclusive` : ""}`,
		),
		[
			`${said.imported ? `judged outside the bench, ${grades ? "grades given" : "picks only"}${numbers.consistency ? `, consistency ${outOf(numbers.consistency)}` : ""}` : `${said.judges.of} ${said.judges.of === 1 ? "judge" : "judges"}`}${judge ? `, ${judge}` : ""}${said.replies ? `, ${said.replies}` : ""}${bias ? `: ${bias}` : ""}`,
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
	const { verdict, grades, againstGrades, pickedTwice } = numbers ?? {};
	const isSplit =
		grades &&
		((verdict === "better" && grades.value < 0) ||
			(verdict === "worse" && grades.value > 0));
	return [
		...correctionLines(said, names.a),
		...(said.again
			? [
					`the samples of compare:${said.again} by rubric ${said.rubric}: its grades are not set against these`,
				]
			: []),
		...repeatLines(said, names),
		...(isSplit
			? ["the picks and the grades say opposite things: read the lost pairs"]
			: []),
		// under 1 in 10 is usual: said only above, with what to do
		...(againstGrades && againstGrades.count * 10 > againstGrades.of
			? [
					`${againstGrades.count} of ${againstGrades.of} picks went to the reply the same judge graded lower, over 1 in 10: read their why lines`,
				]
			: []),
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
				`compare:${record.id}  ${a.label}${against}: ${record.ended ? [foundWords(said), untrustedWords(said)].filter(Boolean).join(" · ") : `judges ${said.judges.count} of ${said.judges.of}`}`,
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
				: [readingLineOf(context, record)],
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
	const { numbers, calibration } = said;
	const versions = Experiment.versions(context, experiment);
	const [a, b] = [versions.get(record.a), versions.get(record.b)];
	const isOpen = calibration && !calibration.found;
	if (!numbers || !a || !b || said.kind !== "full" || said.fromStart || isOpen)
		return [];
	const { verdict, share, pairs, grades, criteria } = numbers;
	const isBaseline =
		Experiment.reference(context, experiment).version === b.key;
	const isAsked =
		isBaseline &&
		verdict === "better" &&
		said.rubric === Experiment.rubrics(experiment).length;
	const named = (is: (each: (typeof criteria)[number]) => boolean) =>
		criteria
			.filter(is)
			.map(({ name, value, clear }) =>
				clear ? `${name} ${signedGrade(value)}` : name,
			)
			.join(", ");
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
		improved: named((each) => each.clear && each.value > 0),
		regressed: named((each) => each.clear && each.value < 0),
		inconclusive: named((each) => !each.clear),
		checks,
		change: a.name,
		judges: untrustedWords(said),
		unconfirmed:
			isAsked &&
			`fresh samples of both${dollars ? `, ~${dollarsText(dollars)}` : ""}`,
	};
	return [
		"for the human, as it stands:",
		`exp:${experiment.id}${isAsked ? ` · keep ${a.address}?` : ""}`,
		`${a.address} vs ${b.address}${isBaseline ? " (baseline)" : ""}   ${FINDING_WORDS[verdict]}${grades ? `  Δ ${signedGrade(grades.value)}` : ""}   ${pairs.won} W · ${pairs.lost} L · ${pairs.tied} T   win rate ${sharePercent(share.value)} %, 95 % CI ${sharePercent(share.low)}–${sharePercent(share.high)}`,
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
	// the human picked otherwise: read where, propose the revision; a decision may still follow
	const revise = correctionNext(context, record, said.corrected);
	if (revise.length) return [...revise, ...decisionsOf(context, record, said)];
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
	const { verdict, share } = said.numbers;
	if (said.kind === "look" || said.kind === "imported") {
		const decisions =
			share.value >= 0.5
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
	return verdict === "better"
		? [decide("keep")]
		: verdict === "worse"
			? [decide("drop")]
			: [decide("drop"), decide("continue")];
}
