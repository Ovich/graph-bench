// `gbench show compare:<n>[/<pair>]` as the page's pane; `show '@exp'`'s comparisons and versions, `show baseline`,
// `--rubrics` and `show v12` as the page draws them (the compare spec §5, the CLI's parity with the page).
import {
	type ComparedPair,
	type ComparisonDetail,
	EXIT,
	NO_OTHER_JUDGE,
	recordedWords,
	type Side,
	type VerbAnswer,
} from "@graph-bench/contracts";
import {
	apartOf,
	Experiment,
	type ExperimentContext,
	type HeldVersion,
} from "../experiment";
import type { LabReadContext } from "../lab";
import { gbenchLine } from "../lib/command-lines";
import { firstOf, plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { ExperimentRecord } from "../records";
import { comparisonsIn } from "./compare-overview";
import { comparisonDetail, namesOf } from "./compare-reads";
import { comparisonAnswer, readingLineOf } from "./compare-words";
import { disagreementsAnswer } from "./corrections";
import { baselineLines, overviewLines, rubricLines } from "./overview-lines";
import { paneOf } from "./pane-lines";
import { againstOf, versionLines } from "./version-lines";

type ShowContext = ExperimentContext &
	LabReadContext &
	Parameters<typeof answerOf>[0];

const gradesOf = ({ a, b }: ComparedPair): string =>
	a.grade === undefined ? "" : `  ${a.grade} vs ${b.grade}`;

export function shownComparison(
	context: ShowContext,
	typed: string,
	options: { disagreements?: boolean } = {},
): VerbAnswer {
	const [, n, at] = /^compare:(\d+)(?:\/(\d+))?$/.exec(typed) ?? [];
	const record = context.records.comparisons.get(Number(n));
	const detail = record && comparisonDetail(context, record.id);
	if (!detail)
		return refused(context, "show", `no ${typed}`, ["gbench show '@exp'"]);
	const labels = {
		a: namesOf(context, record.experiment, record.a).label,
		b: namesOf(context, record.experiment, record.b).label,
	};
	if (options.disagreements && at === undefined)
		return {
			...disagreementsAnswer(context, record, detail, labels),
			address: `gbench://${context.records.project.name}/compare:${record.id}`,
		};
	const whole = comparisonAnswer(context, record);
	if (at !== undefined) {
		const pair = detail.pairs.find((each) => each.n === Number(at));
		return pair
			? {
					...answerOf(
						context,
						"compare",
						pairLines(detail, pair, labels).join("\n"),
						[`gbench show compare:${n}`],
						EXIT.done,
						pair,
					),
					address: `${whole.address}/${pair.n}`,
				}
			: refused(context, "show", `no ${typed}: it has no such pair yet`, [
					`gbench show compare:${n}`,
				]);
	}
	// the pane, as the verb prints it but for the block for the human; while judged, the line that reads it
	const pane = record.ended
		? comparisonAnswer(context, record, { block: false })
		: undefined;
	const lines = pane ? [] : paneOf(context, record);
	return {
		...whole,
		...(pane ? { text: pane.text } : lines ? { text: lines.join("\n") } : {}),
		next: record.ended ? whole.next : [readingLineOf(context, record)],
		data: detail,
	};
}

/** Both replies whole, beside what they answer. */
function pairLines(
	detail: ComparisonDetail,
	pair: ComparedPair,
	labels: Record<Side, string>,
): string[] {
	const { messages = [], source } = detail.facts[pair.case] ?? {};
	const indented = (text: string) => text.replace(/^/gm, "    ");
	const reply = (side: Side) => [
		`${labels[side]} call ${pair[side].call}  ${pair[side].address}${pair[side].reused ? "  reused" : ""}${pair.first === side ? "  shown first" : ""}${pair[side].grades ? `  ${JSON.stringify(pair[side].grades)}` : ""}`,
		indented(pair[side].text),
		...(pair[side].flags ?? []).map(
			(flag) => `  flagged (${flag.criterion}): "${flag.text}": ${flag.why}`,
		),
	];
	return [
		`compare:${detail.n}/${pair.n}  ${pair.case}, pair ${pair.nth} of ${pair.of}: judge ${
			pair.criteria
				? Object.entries(pair.criteria)
						.map(
							([name, { pick, why }]) =>
								`${name} ${pick === "tie" ? "tie" : pick === "a" ? "won" : "lost"}${why ? ` (${why})` : ""}`,
						)
						.join("; ")
				: (pair.result ?? "at work")
		}${pair.calibration ? ` · human ${pair.calibration.result}${pair.calibration.result === pair.result ? "" : ", human differs"}` : ""}${gradesOf(pair)}`,
		...(pair.why ? [`judge: ${pair.why}`] : []),
		...(pair.calibration?.why ? [`human: ${pair.calibration.why}`] : []),
		...messages.flatMap(({ role, text }) => [`${role}:`, indented(text)]),
		...(source ? ["facts:", indented(source)] : []),
		...reply("a"),
		...reply("b"),
	];
}

/** `show '@exp'`'s part from the comparisons: the counts, the baseline, the comparisons and the versions a line each. */
function overviewOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): { counts: string[]; lists: string[] } {
	const held = comparisonsIn(context, experiment);
	const failed = Experiment.rounds(context, experiment.id).reduce(
		(sum, round) => sum + (round.kind === "try" ? round.failed : 0),
		0,
	);
	const { counts, lists } = overviewLines(held, {
		cases: Experiment.caseCounts(context, experiment),
		failed,
		isEnded: experiment.ended !== undefined,
	});
	const testUsed = Experiment.testUsedAt(context, experiment);
	if (testUsed) counts.push(`test set already used at ${testUsed}`);
	// decisions of before had not to say what they rest on; the original is nobody's to judge
	const tried = held.versions.filter(({ number }) => number);
	const alone = tried.filter(
		({ judged: by }) =>
			!by || (by.on === "recorded" && by.judged === NO_OTHER_JUDGE),
	).length;
	const isOld =
		held.comparisons.length === 0 &&
		held.decisions.some(({ basis }) => basis.on === "recorded");
	return {
		counts,
		lists: [
			...lists,
			...(isOld && alone
				? [
						`${alone} of ${plural(tried.length, "version")}: ${recordedWords(NO_OTHER_JUDGE)}`,
					]
				: []),
			...firstOf(apartOf(Experiment.versions(context, experiment).values())),
		],
	};
}

/** The experiment an address names: `'@exp'`, `exp:<n>`. */
const experimentOf = (context: ExperimentContext, typed: string) => {
	const { experiments } = context.records;
	return typed === "@exp"
		? experiments.current()
		: experiments.get(Number(typed.slice("exp:".length)));
};

/** The same, for the experiment an address names. */
export const overviewFor = (context: ExperimentContext, typed: string) => {
	const experiment = experimentOf(context, typed);
	return experiment
		? {
				...overviewOf(context, experiment),
				rubrics: rubricLines(
					comparisonsIn(context, experiment),
					Experiment.rubricChecks(experiment),
				),
			}
		: { counts: [], lists: [], rubrics: [] };
};

/** `show baseline`: the open experiment's, else the last one's. */
export function shownBaseline(context: ShowContext): VerbAnswer {
	const { experiments } = context.records;
	const experiment = experiments.current() ?? experiments.lastEnded();
	if (!experiment)
		return refused(context, "show", "no experiment: no baseline", [
			"gbench experiment --help",
		]);
	// a draft's baseline is its cases' current requests, drawn after the yes
	if (experiment.state === "draft") {
		const named = experiment.mandate.baseline;
		return answerOf(
			context,
			"show",
			named
				? `baseline: the cases' current requests (${named}), drawn after the yes (exp:${experiment.id}, draft)`
				: `baseline: the cases' current requests, once the cases are named (exp:${experiment.id}, draft)`,
			[
				named
					? "gbench show '@draft'"
					: gbenchLine(
							...["experiment", "--cases", "tag:<tag>", "--test", "tag:<tag>"],
							...["--why", "<why>"],
						),
			],
			EXIT.done,
			{ baseline: named ?? null },
		);
	}
	const held = comparisonsIn(context, experiment);
	const version = Experiment.versions(context, experiment).get(
		held.reference.version,
	);
	return {
		...answerOf(
			context,
			"show",
			baselineLines(held).join("\n"),
			[version ? gbenchLine("show", version.address) : "gbench show '@exp'"],
			EXIT.done,
			{ reference: held.reference },
		),
		address: `gbench://${context.records.project.name}/exp:${experiment.id}/baseline`,
	};
}

/**
 * `show v12`, as the page opens a version; `show v12 --diff original|parent|v7` against another than the one it was
 * compared with; `show v12/<case>`, that case's samples (its variant's show).
 */
export function shownVersion(
	context: ShowContext,
	experiment: ExperimentRecord,
	version: HeldVersion,
	typedAgainst: string | undefined,
): VerbAnswer {
	const held = comparisonsIn(context, experiment);
	const versions = Experiment.versions(context, experiment);
	const against = againstOf(held, version.key, typedAgainst, versions);
	if (typeof against === "string")
		return refused(context, "show", against, [
			gbenchLine("show", version.address),
		]);
	const [firstCase] = version.cases.keys();
	return answerOf(
		context,
		"show",
		versionLines(context, experiment, held, version, against).join("\n"),
		[
			...(firstCase === undefined
				? []
				: [gbenchLine("show", `${version.address}/${firstCase}`)]),
			"gbench show '@exp'",
		],
		EXIT.done,
		held.versions.find((each) => each.key === version.key) ?? {},
	);
}
