// What a finished comparison says in the CLI: the verdict, the share, each difference with its interval, and what a judge
// may have leaned to; then the one command that follows.
import {
	type Comparison,
	type Count,
	EXIT,
	type Interval,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { Experiment, type ExperimentContext } from "../experiment";
import { gbenchLine } from "../lib/command-lines";
import { answerOf } from "../lib/verb-answers";
import type { ComparisonRecord } from "../records";
import { comparisonOf, nameOf } from "./compare-reads";

const percent = (share: number): string => `${Math.round(share * 100)}`;
const outOf = ({ count, of }: Count): string => `${percent(count / of)} %`;
export const signed = (grade: number): string =>
	`${grade > 0 ? "+" : ""}${grade.toFixed(1)}`;
const between = ({ low, high }: Interval): string =>
	`(${signed(low)} to ${signed(high)})`;

const VERDICTS = {
	full: (said: Comparison) => said.numbers?.verdict,
	look: ({ numbers }: Comparison) => {
		const share = numbers?.share.value ?? 0.5;
		return `a look, leans ${share > 0.5 ? "better" : share < 0.5 ? "worse" : "neither way"}`;
	},
	same: () => "the judge against itself",
} as const;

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
	const size = `${cases} cases, ${picks} picks, ${pairs.tied} ties${pairs.noPick ? `, ${pairs.noPick} without a pick` : ""}`;
	if (kind === "same")
		return [
			`its two orders agree on ${numbers.ordersAgree ? outOf(numbers.ordersAgree) : "no pair"}; ${leans.join(", ")}`,
			size,
		];
	const rows = [
		...(grades ? [{ name: "grades", ...grades }] : []),
		...criteria.map((each) => ({ ...each, name: `  ${each.name}` })),
	];
	const width = Math.max(0, ...rows.map(({ name }) => name.length));
	return [
		`${percent(share.value)} % of the picks for "${names.a}", between ${percent(share.low)} and ${percent(share.high)}; even is 50. ${size}`,
		...rows.map(
			(each) =>
				`${each.name.padEnd(width)}  ${signed(each.value)}  ${between(each).padEnd(15)}  ${each.a.toFixed(1)} against ${each.b.toFixed(1)}`,
		),
		[
			`${said.judges.of} ${said.judges.of === 1 ? "judge" : "judges"}${judge ? `, ${judge}` : ""}${said.replies ? `, ${said.replies}` : ""}: ${leans.join(", ")}`,
			...(numbers.alike
				? [
						`${percent(numbers.alike.share)} % at similar length (${numbers.alike.pairs} pairs)`,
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

/** The figures stand apart from what may have moved them. */
function noteLines(said: Comparison, names: { b: string }): string[] {
	const failed = said.failed.a + said.failed.b;
	return [
		...(failed
			? [
					`${failed} sends failed and were left out: ${said.failed.a} and ${said.failed.b}`,
				]
			: []),
		...(said.choseBy
			? [
					`the answers of "${names.b}" are those that chose it (compare:${said.choseBy}): its luck is in this`,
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
	const [a, b] = [record.a, record.b].map((key) =>
		nameOf(context, record.experiment, key),
	) as [string, string];
	const names = { a, b };
	const experiment = context.records.experiments.get(record.experiment);
	const isReference =
		experiment &&
		Experiment.reference(context, experiment).version === record.b;
	const against =
		said.kind === "same"
			? ""
			: ` against ${isReference ? "the reference " : ""}"${b}"`;
	return {
		...answerOf(
			context,
			"compare",
			[
				`compare:${record.id}  "${a}"${against}: ${record.ended ? (VERDICTS[said.kind](said) ?? "nothing to say") : `judges ${said.judges.count} of ${said.judges.of}`}`,
				...(record.ended
					? [
							...numberLines(said, names, record.setup.judge),
							...noteLines(said, names),
						]
					: []),
			].join("\n"),
			record.ended ? nextOf(context, record, said) : [],
			EXIT.done,
			{ ...said, names },
		),
		address: `gbench://${context.records.project.name}/compare:${record.id}`,
	};
}

/** What the verdict leads to: one decision, or the comparison it takes first. */
function nextOf(
	context: ExperimentContext,
	record: ComparisonRecord,
	said: Comparison,
): string[] {
	const experiment = context.records.experiments.get(record.experiment);
	const version =
		experiment && Experiment.versions(context, experiment).get(record.a);
	const variant = [...(version?.cases.values() ?? [])].at(-1)?.name;
	if (said.kind === "same" || !said.numbers || !variant)
		return ["gbench show '@exp'"];
	const decide = (kind: string) =>
		gbenchLine("decide", `v:${variant}`, kind, "<reason>");
	const { verdict, share } = said.numbers;
	if (said.kind === "look")
		return share.value > 0.5
			? [gbenchLine("compare", `v:${variant}`), decide("go-on")]
			: [decide("drop"), decide("go-on")];
	return verdict === "better"
		? [decide("keep")]
		: verdict === "worse"
			? [decide("drop")]
			: [decide("drop"), decide("go-on")];
}
