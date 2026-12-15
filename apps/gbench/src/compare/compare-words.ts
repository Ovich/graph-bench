// What a finished comparison says in the CLI: the verdict, the share, each difference with its interval, and what a judge
// may have leaned to; then the one command that follows.
import {
	type Comparison,
	type Count,
	EXIT,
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
	luckWords,
} from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf } from "../lib/verb-answers";
import type { ComparisonRecord, ExperimentRecord } from "../records";
import { comparisonOf, namesOf } from "./compare-reads";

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
	"failed sends": "too many sends failed on one side",
	"samples left out": "too many samples of one side were left out",
} as const;

/** Beside a verdict, when it does not speak for all the cases both versions have. */
export const onCases = (cases: number, shared: number): string =>
	cases < shared ? `, on ${cases} of ${shared} cases` : "";

function foundWords({ kind, numbers, casesShared }: Comparison): string {
	if (kind === "same") return "the judge against itself";
	if (!numbers) return "nothing to say";
	const found = `${numbers.found}${onCases(numbers.cases, casesShared)}`;
	return kind === "look"
		? `a look, ${found}${found.startsWith("leans neither") ? `: it leans from ${sharePercent(LEANS_FROM)} %` : ""}`
		: `${found}${numbers.openFor ? `, for ${OPEN_FOR[numbers.openFor]}` : ""}`;
}

const earlierWords = (found: Finding, name = ""): string =>
	found.startsWith("leans")
		? `, a look, ${found}`
		: found === "not certain"
			? `, ${found}`
			: ` said ${name} is ${found}`;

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
	const picks = pairs.won + pairs.lost + pairs.tied;
	const leans = [
		...(longer ? [`the longer reply wins ${outOf(longer)}`] : []),
		...(second ? [`second place ${outOf(second)}`] : []),
	];
	const size = `${plural(cases, "case")}, ${plural(picks, "pick")}, ${plural(pairs.tied, "tie")}${pairs.noPick ? `, ${pairs.noPick} without a pick` : ""}`;
	if (kind === "same")
		return [
			`its two orders agree on ${numbers.ordersAgree ? outOf(numbers.ordersAgree) : "no pair"}; ${leans.join(", ")}`,
			size,
		];
	const rows = [
		...(grades ? [{ name: "grades", sure: "", ...grades }] : []),
		// several criteria, several chances of a false one: each is asked more
		...criteria.map((each) => ({
			...each,
			name: `  ${each.name}`,
			sure: ", 99 %",
		})),
	];
	const width = Math.max(0, ...rows.map(({ name }) => name.length));
	return [
		`${sharePercent(share.value)} % for ${names.a}, every case counted once, between ${sharePercent(share.low)} and ${sharePercent(share.high)}, 95 %; even is 50. ${size}`,
		...rows.map(
			(each) =>
				`${each.name.padEnd(width)}  ${signedGrade(each.value)}  ${between(each, each.sure).padEnd(15)}  ${each.a.toFixed(1)} against ${each.b.toFixed(1)}${numbers.equal ? " where they differ" : ""}${each.cases < cases ? `, ${each.cases} cases graded` : ""}${isFewApart(each) ? `, only ${plural(each.differ, "case")} differ: not certain` : ""}`,
		),
		[
			`${said.judges.of} ${said.judges.of === 1 ? "judge" : "judges"}${judge ? `, ${judge}` : ""}${said.replies ? `, ${said.replies}` : ""}${leans.length ? `: ${leans.join(", ")}` : ""}`,
			...(numbers.alike
				? [
						`${sharePercent(numbers.alike.share)} % at similar length (${numbers.alike.pairs} pairs)`,
					]
				: []),
			...(said.againstItself
				? [
						`against itself it agreed on ${outOf(said.againstItself)} (compare:${said.againstItself.n})`,
					]
				: []),
		].join("; "),
	];
}

/** Beside the judges' share, never in it. */
function humanLines(
	{ human }: Comparison,
	names: { a: string; b: string },
): string[] {
	if (!human) return [];
	const { judged, found } = human;
	return [
		found
			? `the human judged ${judged.of} pairs: ${found.a} for ${names.a}, ${found.b} for ${names.b}, ${plural(found.ties, "tie")}; as the judges on ${found.asJudges.count} of ${found.asJudges.of}`
			: `the human is judging it, ${judged.count} of ${judged.of} pairs so far: tell them nothing of what it found`,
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
		...humanLines(said, names),
		...(said.again
			? [
					`the answers of compare:${said.again} by rubric ${said.rubric}: its grades are not set against these`,
				]
			: []),
		...repeatLines(said, names),
		...(isSplit
			? ["the picks and the grades say opposite things: read the lost pairs"]
			: []),
		...(againstGrades
			? [
					`${againstGrades.count} of ${againstGrades.of} picks went to the reply the same judge graded lower`,
				]
			: []),
		...(pickedTwice
			? [
					`${pickedTwice} pairs were picked twice, not the same: the first pick counts`,
				]
			: []),
		...(failed
			? [
					`${failed} sends failed and were left out: ${said.failed.a} and ${said.failed.b}`,
				]
			: []),
		...(choseBy
			? [
					`the answers of ${names[choseBy.side]} are those that chose it (compare:${choseBy.n}): its luck is in this`,
				]
			: []),
		...(said.messagesLeftOut
			? [
					`${said.messagesLeftOut} messages differ between the versions and were kept from the judges: if a fact is in them, give it with --sources`,
				]
			: []),
	];
}

/** `compare:<n>`, said and told what follows; its setup alone while judges are out. */
export function comparisonAnswer(
	context: ExperimentContext,
	record: ComparisonRecord,
): VerbAnswer {
	const said = comparisonOf(context, record);
	const a = namesOf(context, record.experiment, record.a);
	const b = namesOf(context, record.experiment, record.b);
	const labels = { a: a.label, b: b.label };
	const experiment = context.records.experiments.get(record.experiment);
	const isReference =
		experiment &&
		Experiment.reference(context, experiment).version === record.b;
	const against =
		said.kind === "same"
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
							...(experiment && said.fromStart
								? keepLines(context, experiment, record)
								: []),
							...flatLines(said),
							...(said.numbers?.verdict === "better" &&
							!said.fromStart &&
							experiment
								? luckWords(Experiment.compared(context, experiment))
								: []),
						]
					: []),
			].join("\n"),
			record.ended ? nextOf(context, record, said) : [],
			EXIT.done,
			{ ...said, names: { a: a.name, b: b.name } },
		),
		address: `gbench://${context.records.project.name}/compare:${record.id}`,
	};
}

/** Better on the whole is not better at everything: said last, above what to do next. */
function flatLines({ numbers }: Comparison): string[] {
	if (numbers?.verdict !== "better") return [];
	const named = (held: typeof numbers.criteria) =>
		held.map(({ name }) => name).join(", ");
	const flat = numbers.criteria.filter((each) => !each.clear);
	const worse = numbers.criteria.filter((each) => each.clear && each.value < 0);
	return [
		...(flat.length ? [`no certain difference on: ${named(flat)}`] : []),
		...(worse.length ? [`worse on: ${named(worse)}`] : []),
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
	if (said.kind === "same" || !said.numbers || !version)
		return ["gbench show '@exp'"];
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
	const decide = (kind: string) =>
		gbenchLine("decide", version.address, kind, "<reason>");
	const { verdict, share } = said.numbers;
	if (said.kind === "look") {
		const decisions =
			share.value >= 0.5
				? [decide("go-on"), decide("drop")]
				: [decide("drop"), decide("go-on")];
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
			: [decide("drop"), decide("go-on")];
}
