// `gbench show <version>[/<case>[/<replay>]] --diff` (runs-cases-waves, section 3): only the lines that differ between a
// version's output and what it is judged against, on the text the judges read, else on the output; before any judging too.
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { Cases, firstMessageOf, inFewWords } from "../cases";
import { readTextsOf } from "../compare";
import { CHARS_PER_TOKEN, SHOW_MAX_DEFAULT } from "../lib/answer-cap";
import { gbenchLine } from "../lib/command-lines";
import { type DiffLine, diffLines } from "../lib/line-diff";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records, SampleRecord } from "../records";
import { originalIn, referenceOf, samplesOf } from "./experiment-state";
import { shortList } from "./short-list";
import { type CaseShown, caseOf, lossesOf, outputsOf } from "./show-case";

/** What one text of a replay came to beside the reference's: a judge's reading of it, where its questions read several. */
interface TextDiff {
	readings?: string[];
	same: number;
	changed: DiffLine[];
}

interface ReplayDiff {
	shown: CaseShown;
	/** Why there are no two texts to set side by side. */
	apart?: string;
	texts: TextDiff[];
	isSame: boolean;
}

/** The text's lines, whatever their endings: a `\r` alone does not make a line changed. */
const linesOf = (text: string) => text.split(/\r?\n/);

/** The lines that differ, and how many don't: the ends the two share are set aside first, a long output being mostly the same. */
function textDiff(before: string, after: string): TextDiff {
	const [one, other] = [linesOf(before), linesOf(after)];
	const least = Math.min(one.length, other.length);
	let head = 0;
	while (head < least && one[head] === other[head]) head++;
	let tail = 0;
	while (tail < least - head && one.at(-1 - tail) === other.at(-1 - tail))
		tail++;
	const between = diffLines(
		one.slice(head, one.length - tail),
		other.slice(head, other.length - tail),
	);
	const changed = between.filter(({ mark }) => mark !== " ");
	return { same: head + tail + between.length - changed.length, changed };
}

/** The two texts of each reading the judges had of a pair; none where they had not read both. */
function judgedTextsOf({ comparison, sample, against }: CaseShown) {
	if (!comparison || !against) return [];
	const others = readTextsOf(comparison.setup, sample.id);
	const its = readTextsOf(comparison.setup, against.id);
	const pairs = its.flatMap(({ readings, text }) => {
		const other = others.find((each) =>
			each.readings.some((name) => readings.includes(name)),
		);
		return other ? [{ readings, before: text, after: other.text }] : [];
	});
	return pairs.length === its.length ? pairs : [];
}

/** A version as a sentence names it. */
const inWords = (records: Records, version: string) =>
	records.versions.get(version)?.original ? "the original" : version;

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
	return (
		crashed && `${crashed}; ${one ? version : reference} answered on its side`
	);
}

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
			? judged.map(({ readings, before, after }) => ({
					...(judged.length > 1 ? { readings } : {}),
					...textDiff(before, after),
				}))
			: [
					textDiff(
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

/** A part of the answer: its line, then its changed lines. */
interface Part {
	/** What is typed to read it alone. */
	address: string;
	head: string;
	lines: string[];
}

function partOf(
	{ shown, apart, texts, isSame }: ReplayDiff,
	{ isMostLost, alsoIn = [] }: { isMostLost: boolean; alsoIn?: number[] },
): Omit<Part, "address"> {
	const same = texts.reduce((sum, each) => sum + each.same, 0);
	const unchanged = `nothing changed${alsoIn.length ? `, but in replay ${alsoIn.join(", ")}` : ""}`;
	return {
		head: [
			`replay ${shown.replay} of ${shown.of}${isMostLost && shown.of > 1 ? ", the one it lost most" : ""}`,
			apart ?? (isSame ? unchanged : `${plural(same, "line")} the same`),
		].join(" · "),
		lines: texts.flatMap(({ readings, changed }) =>
			changed.length
				? [
						...(readings ? [`  (${readings.join(", ")})`] : []),
						...changed.map(({ mark, text }) => `  ${mark} ${text}`),
					]
				: [],
		),
	};
}

/** The parts that fit, how many of them whole; the first one cut where it alone is too long. */
function partsWithin(
	parts: readonly Part[],
	chars: number,
): { lines: string[]; whole: number } {
	const lines: string[] = [];
	let used = 0;
	for (const [at, { head, lines: its }] of parts.entries()) {
		const whole = [head, ...its];
		const size = whole.reduce((sum, line) => sum + line.length + 1, 0);
		if (used + size <= chars) {
			lines.push(...whole);
			used += size;
			continue;
		}
		if (at > 0) return { lines, whole: at };
		lines.push(head);
		used += head.length + 1;
		for (const [index, line] of its.entries()) {
			const room = Math.max(0, chars - used);
			if (line.length + 1 > room) {
				const more = its.length - index - 1;
				lines.push(
					`${line.slice(0, room)}… ${plural(line.length - room, "character")}${more ? ` and ${plural(more, "line")}` : ""} more`,
				);
				return { lines, whole: 0 };
			}
			lines.push(line);
			used += line.length + 1;
		}
	}
	return { lines, whole: parts.length };
}

const wordsOf = (records: Records, name: string): string => {
	const [found] = Cases.named(records, [name]);
	const words = found && inFewWords(firstMessageOf(found.input));
	return words ? ` · "${words}"` : "";
};

/** `3 cases, 2 with nothing changed`; all of them: `3 cases, nothing changed`. */
const countedText = (count: number, unit: string, same: number) =>
	`${plural(count, unit)}${same ? `, ${same === count ? "" : `${same} with `}nothing changed` : ""}`;

/** `--max <tokens>`, about 2k where none is given; nothing where it is no number of them. */
function charsOf(max: string | boolean | undefined): number | undefined {
	const tokens = max === undefined ? SHOW_MAX_DEFAULT : Number(max);
	return typeof max !== "boolean" && Number.isInteger(tokens) && tokens > 0
		? tokens * CHARS_PER_TOKEN
		: undefined;
}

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
	const chars = charsOf(max);
	if (chars === undefined)
		return refused(
			context,
			"show",
			`--max takes a whole number of tokens above 0, not ${String(max)}`,
			[gbenchLine("show", asked, "--diff", "--max", String(SHOW_MAX_DEFAULT))],
		);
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
		: Cases.asRecorded(records, [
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
			head: `${shown.case}${wordsOf(records, shown.case)}${against} · ${head}`,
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
				`exp:${experiment.n} · ${asked}${name ? wordsOf(records, name) : ""} · against ${against} · ${countedText(parts.length, name ? "replay" : "case", same)}`,
				...lines,
				...(left.length ? [`… not whole here: ${shortList(left)}`] : []),
			].join("\n"),
			[
				...(left.length
					? [
							gbenchLine(
								"show",
								asked,
								"--diff",
								"--max",
								String((chars / CHARS_PER_TOKEN) * 4),
							),
						]
					: []),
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
