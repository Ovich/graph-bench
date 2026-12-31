// `gbench show <version>[/<case>[/<replay>]] --diff` (runs-cases-waves, section 3): only the lines that differ between a
// version's output and what it is judged against, on the text the judges read, else on the output; before any judging too.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { readTextsOf } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records, SampleRecord } from "../records";
import {
	charsAsked,
	inWords,
	maxRefused,
	openingWordsOf,
	type Part,
	partsWithin,
	widerLine,
} from "./answer-parts";
import {
	changedLines,
	type LinesDiff,
	outputDiff,
	textDiff,
} from "./output-diff";
import { originalIn, referenceOf, samplesOf } from "./reading/experiment-state";
import { shortList } from "./reading/short-list";
import { asListed } from "./reading/waves";
import { type CaseShown, caseOf, lossesOf, outputsOf } from "./show-case";

/** What one text of a replay came to beside the reference's: a judge's reading of it, where its questions read several. */
interface TextDiff extends LinesDiff {
	readings?: string[];
}

interface ReplayDiff {
	shown: CaseShown;
	/** Why there are no two texts to set side by side. */
	apart?: string;
	texts: TextDiff[];
	isSame: boolean;
}

/** The two texts of each reading the judges had of a pair, and whether a reader gave them; none where they had not read both. */
function judgedTextsOf({ comparison, sample, against }: CaseShown) {
	if (!comparison || !against) return [];
	const others = readTextsOf(comparison.setup, sample.id);
	const its = readTextsOf(comparison.setup, against.id);
	const isThroughReader = (names: readonly string[]) =>
		comparison.setup.criteria.some(
			({ name, reader }) => reader && names.includes(name),
		);
	const pairs = its.flatMap(({ readings, text }) => {
		const other = others.find((each) =>
			each.readings.some((name) => readings.includes(name)),
		);
		return other
			? [
					{
						readings,
						before: text,
						after: other.text,
						isThroughReader: isThroughReader(readings),
					},
				]
			: [];
	});
	return pairs.length === its.length ? pairs : [];
}

/** Why a replay has no text beside the reference's: a side that crashed, or a reference not replayed there. */
function apartOf(
	records: Records,
	{ sample, against, version, reference: of }: CaseShown,
): string | undefined {
	const reference = inWords(records, of);
	if (!against) return `${reference} has no replay of it`;
	const crash = (name: string, { failed }: SampleRecord) =>
		failed ? `${name} failed: ${failed}` : undefined;
	const [one, other] = [crash(reference, against), crash(version, sample)];
	if (one && other) return `${other}; ${one}`;
	const crashed = one ?? other;
	return crashed && `${crashed}; ${one ? version : reference} gave an output`;
}

/** What a reader gives is text already; an output is read for the texts it holds. */
const diffOf = (isThroughReader: boolean) =>
	isThroughReader ? textDiff : outputDiff;

function replayDiffs(
	records: Records,
	experiment: ExperimentRecord,
	shown: readonly CaseShown[],
): ReplayDiff[] {
	const read = shown.map((each) => {
		const apart = apartOf(records, each);
		return { each, apart, judged: apart ? [] : judgedTextsOf(each) };
	});
	// what no judge read yet is read here, a reader's program run once for all
	const outputs = outputsOf(
		records,
		experiment,
		read.flatMap(({ each, apart, judged }) =>
			apart || judged.length || !each.against
				? []
				: [each.against, each.sample],
		),
	);
	return read.map(({ each, apart, judged }) => {
		if (apart) return { shown: each, apart, texts: [], isSame: false };
		const texts = judged.length
			? judged.map(({ readings, before, after, isThroughReader }) => ({
					...(judged.length > 1 ? { readings } : {}),
					...diffOf(isThroughReader)(before, after),
				}))
			: [
					diffOf(Boolean(experiment.setup.file.read.read))(
						outputs.get(each.against?.id ?? "") ?? "",
						outputs.get(each.sample.id) ?? "",
					),
				];
		return {
			shown: each,
			texts,
			isSame: texts.every(({ changed }) => !changed.length),
		};
	});
}

function partOf(
	{ shown, apart, texts, isSame }: ReplayDiff,
	{ isMostLost, alsoIn = [] }: { isMostLost: boolean; alsoIn?: number[] },
): Omit<Part, "address"> {
	const same = texts.reduce((sum, each) => sum + each.same, 0);
	const unchanged = `nothing changed${alsoIn.length ? `, but in replay ${alsoIn.join(", ")}` : ""}`;
	return {
		head: [
			`replay ${shown.replay} of ${shown.of}${isMostLost && shown.of > 1 ? ", the one it was worst on" : ""}`,
			apart ?? (isSame ? unchanged : `${plural(same, "line")} the same`),
		].join(" · "),
		lines: texts.flatMap(({ readings, changed }) =>
			changed.length
				? [
						...(readings ? [`  (${readings.join(", ")})`] : []),
						...changedLines(changed),
					]
				: [],
		),
	};
}

/** `3 cases, 2 with nothing changed`; all of them: `3 cases, nothing changed`. */
const countedText = (count: number, unit: string, same: number) =>
	`${plural(count, unit)}${same ? `, ${same === count ? "" : `${same} with `}nothing changed` : ""}`;

/** A version, a case at a time, the replay it lost most; one case, all its replays; one replay. */
export function diffAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	version: string,
	{
		name,
		replay,
		max,
	}: { name?: string; replay?: number; max?: string | boolean },
): VerbAnswer {
	const { records } = context;
	const original = originalIn(records, experiment);
	const asked = [version, name, replay].filter(Boolean).join("/");
	const chars = charsAsked(max);
	if (chars === undefined)
		return maxRefused(context, max, ["show", asked, "--diff"]);
	if (version === original)
		return refused(
			context,
			"show",
			"the original is what the others are set beside: --diff reads a version",
			[gbenchLine("show", asked)],
		);
	const reference = referenceOf(records, experiment, version);
	const shownOf = (its: string, k?: number) =>
		caseOf(records, experiment, version, its, k) ?? [];
	const diffs = (shown: readonly CaseShown[]) =>
		replayDiffs(records, experiment, shown);
	const names = name
		? [name]
		: asListed(experiment.setup, [
				...new Set(
					samplesOf(records, experiment.n, version).map(
						({ caseName }) => caseName,
					),
				),
			]);
	const mostLost = names.flatMap((each) => shownOf(each));
	const isMostLost = ({ shown }: ReplayDiff) =>
		lossesOf(shown.answers) > 0 &&
		mostLost.some((each) => each.sample.id === shown.sample.id);
	const everyReplayOf = ({ case: its, of }: CaseShown) =>
		diffs(Array.from({ length: of }, (_, k) => shownOf(its, k + 1)).flat());
	const read =
		name === undefined
			? diffs(mostLost)
			: replay
				? diffs([shownOf(name, replay)].flat())
				: mostLost.flatMap(everyReplayOf);
	const parts = read.map((each): Part & { isSame: boolean } => {
		const { shown, isSame } = each;
		const address = `${version}/${shown.case}`;
		if (name)
			return {
				address: `${address}/${shown.replay}`,
				isSame,
				...partOf(each, { isMostLost: isMostLost(each) }),
			};
		const alsoIn = isSame
			? everyReplayOf(shown).flatMap((other) =>
					other.isSame ? [] : [other.shown.replay],
				)
			: [];
		const { head, lines } = partOf(each, {
			isMostLost: isMostLost(each),
			alsoIn,
		});
		const against =
			shown.reference === reference
				? ""
				: ` · against ${inWords(records, shown.reference)}`;
		return {
			address,
			isSame: isSame && !alsoIn.length,
			head: `${shown.case}${openingWordsOf(records, experiment.n, shown.case)}${against} · ${head}`,
			lines,
		};
	});
	const changed = parts.filter(({ isSame }) => !isSame);
	const same = parts.length - changed.length;
	const { lines, whole } = partsWithin(changed, chars);
	const left = changed.slice(whole).map(({ address }) => address);
	const against = inWords(
		records,
		name ? (read[0]?.shown.reference ?? reference) : reference,
	);
	return {
		...answerOf(
			context,
			"show",
			[
				`exp:${experiment.n} · ${asked}${name ? openingWordsOf(records, experiment.n, name) : ""} · against ${against} · ${countedText(parts.length, name ? "replay" : "case", same)}`,
				...lines,
				...(left.length ? [`… not whole here: ${shortList(left)}`] : []),
			].join("\n"),
			[
				...(left.length ? [widerLine(["show", asked, "--diff"], chars)] : []),
				gbenchLine("show", changed[0]?.address ?? version),
			],
			EXIT.done,
			{
				version,
				against: reference,
				// `--json` under the same cap: the texts of what is whole above
				replays: read
					.filter((_, at) => !left.includes(parts[at]?.address ?? ""))
					.map(({ shown, apart, texts, isSame }) => ({
						case: shown.case,
						replay: shown.replay,
						of: shown.of,
						isSame,
						...(apart ? { apart } : { texts }),
					})),
				...(left.length ? { left } : {}),
			},
		),
		truncated: left.length > 0,
	};
}
