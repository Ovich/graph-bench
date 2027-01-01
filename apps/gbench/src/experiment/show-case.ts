// One case of a version, whole: both outputs as the judges read them, what they chose and why, and each model call's raw
// answer. Where no replay is named it is the one that lost on the most questions.
import {
	disagreedWordsOf,
	type PairJudgement,
	reasonWithLetters,
} from "@graph-bench/contracts";
import { answersByPair, Compare, ordersOf, readTextsOf } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import type {
	ComparisonRecord,
	DrawnPair,
	ExperimentRecord,
	Records,
	SampleCallRecord,
	SampleRecord,
} from "../records";
import {
	originalIn,
	ownPrefix,
	referenceOf,
	samplesOf,
} from "./reading/experiment-state";
import { finalStepOf } from "./reading/final-step";
import { comparisonOf, stillToJudge } from "./reading/standing-comparison";
import { confirmingOn, wantedOf } from "./reading/waves";
import { sentCallLines, sentData, sentHead } from "./sent-changes";

/** A model call's raw answer printed up to here among a case's lines; the call alone shows it whole. */
const SHOWN_MOST = 4_000;

/**
 * Text indented under its label, whole; C3-7: cut at SHOWN_MOST only where `wholeAt` names the exact line that shows it
 * whole (a call's answer within its case).
 */
export const block = (text: string, wholeAt?: string): string[] => {
	const shown =
		wholeAt && text.length > SHOWN_MOST
			? `${text.slice(0, SHOWN_MOST)}\n… ${text.length - SHOWN_MOST} characters more, whole with ${wholeAt}`
			: text;
	return shown.split("\n").map((line) => `    ${line}`);
};

const asText = (value: unknown): string =>
	typeof value === "string" ? value : JSON.stringify(value, null, 2);

/** The reference's replay of the same number, as a comparison will pair them; its first where it has fewer. */
const besideOf = (its: readonly SampleRecord[], index: number) =>
	its[index] ?? its[0];

/** On how many questions the second version lost this pair. */
export function lossesOf(answers: readonly PairJudgement[]): number {
	let lost = 0;
	for (const its of Map.groupBy(answers, (each) => each.reading).values()) {
		const picks = its.filter((each) => each.side === "pair");
		const mean =
			picks.reduce((sum, each) => sum + each.value, 0) / (picks.length || 1);
		const [a, b] = (["a", "b"] as const).map(
			(side) => its.find((each) => each.side === side)?.value,
		);
		if (picks.length ? mean > 0.5 : a !== undefined && b !== undefined && b < a)
			lost++;
	}
	return lost;
}

export interface CaseShown {
	version: string;
	case: string;
	/** Which replay, of how many. */
	replay: number;
	of: number;
	/** Where the sample was made: `replayed in finish 2026-12-22 03:41`, `from start …`, `from exp:3 …` (T54). */
	made: string;
	/** What it is beside: what the version is judged against, the original on the cases that confirm it. */
	reference: string;
	sample: SampleRecord;
	against?: SampleRecord;
	/** Which of the reference's replays that is, as `show` numbers them. */
	againstReplay?: number;
	/** Set beside a version named with --against, not the one it is judged against now. */
	isAgainstAsked?: true;
	answers: readonly PairJudgement[];
	comparison?: ComparisonRecord;
	pair?: DrawnPair;
	/** Of the original, judged against itself: the two replays its answers are of, by their numbers; one it left alone; and
	 * the comparison they are in, by the pair's id or the replay's. */
	itself?: { a: string; b?: string; in: ComparisonRecord; id: string };
}

/** A version's replays of a case, in the order `show` numbers them. */
export const replaysOn = (
	records: Records,
	{ n }: Pick<ExperimentRecord, "n">,
	version: string,
	name: string,
): SampleRecord[] =>
	samplesOf(records, n, version, name).sort(
		(one, other) => numberOf(one) - numberOf(other),
	);

export function caseOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	name: string,
	replay?: number,
	/** Whom to set it beside, where it isn't what the version is judged against now (F45). */
	against?: string,
): CaseShown | undefined {
	const on = (of: string) => replaysOn(records, experiment, of, name);
	const samples = on(version);
	if (!samples.length) return undefined;
	const original = originalIn(records, experiment);
	const isConfirming =
		confirmingOn(experiment.setup, version).has(name) &&
		!wantedOf(experiment.setup, version).has(name);
	const reference =
		against ??
		(isConfirming ? original : referenceOf(records, experiment, version));
	const comparison =
		version === original
			? undefined
			: holding(records, experiment, reference, version, name);
	const byPair = comparison && answersByPair(records, comparison);
	const pairs = (comparison?.setup.pairs ?? [])
		.filter((pair) => pair.case === name)
		.map((pair) => ({
			pair,
			answers: byPair?.get(pair.id) ?? [],
		}));
	const worst = [...pairs].sort(
		(one, other) => lossesOf(other.answers) - lossesOf(one.answers),
	)[0];
	const index = replay
		? replay - 1
		: Math.max(
				0,
				samples.findIndex(({ id }) => id === worst?.pair.b),
			);
	const sample = samples[index];
	if (!sample) return undefined;
	const own =
		version === original && against === undefined
			? itselfAnswers(records, experiment, samples, sample)
			: undefined;
	const found = pairs.find(({ pair }) => pair.b === sample.id);
	const beside = found
		? records.samples.get(found.pair.a)
		: version === original
			? undefined
			: besideOf(on(reference), index);
	return {
		version,
		case: name,
		replay: index + 1,
		of: samples.length,
		made: madeWhere(records, experiment, sample),
		reference,
		...(against === undefined ||
		against === referenceOf(records, experiment, version)
			? {}
			: { isAgainstAsked: true as const }),
		sample,
		...(beside
			? {
					against: beside,
					againstReplay:
						on(reference).findIndex(({ id }) => id === beside.id) + 1,
				}
			: {}),
		answers: found?.answers ?? own?.answers ?? [],
		...(own ? { itself: own.itself } : {}),
		...(comparison ? { comparison } : {}),
		...(found ? { pair: found.pair } : {}),
	};
}

/** What a replay of the original was answered, against another of its own; or alone, where the case left it none. */
function itselfAnswers(
	records: Records,
	experiment: ExperimentRecord,
	samples: readonly SampleRecord[],
	{ id, version, caseName }: SampleRecord,
): Required<Pick<CaseShown, "answers" | "itself">> | undefined {
	const judged = holding(records, experiment, version, version, caseName);
	if (!judged) return undefined;
	const nameOf = (sample: string) =>
		`replay ${samples.findIndex((each) => each.id === sample) + 1}`;
	const pair = judged.setup.pairs.find(({ a, b }) => a === id || b === id);
	const of = { in: judged, id: pair?.id ?? id };
	return {
		answers: answersByPair(records, judged).get(of.id) ?? [],
		itself: pair
			? { a: nameOf(pair.a), b: nameOf(pair.b), ...of }
			: { a: nameOf(id), ...of },
	};
}

/** Whom a replay was judged against, an answer in: each can be read with `--against`. */
export function judgedAgainst(
	records: Records,
	experiment: ExperimentRecord,
	{ version, case: name, replay }: CaseShown,
): string[] {
	const others = records.comparisons
		.of(experiment.n)
		.flatMap(({ setup }) => (setup.b === version ? [setup.a] : []));
	return [...new Set(others)].filter(
		(other) =>
			other !== version &&
			caseOf(records, experiment, version, name, replay, other)?.answers.length,
	);
}

/** The version's comparison with its reference that holds the case: on those worked on, else what confirmed it. */
function holding(
	records: Records,
	experiment: ExperimentRecord,
	reference: string,
	version: string,
	name: string,
): ComparisonRecord | undefined {
	const holds = ({ setup }: ComparisonRecord) =>
		setup.pairs.some((pair) => pair.case === name);
	const workedOn = comparisonOf(records, experiment, reference, version);
	return !workedOn || !holds(workedOn)
		? (records.comparisons
				.of(experiment.n)
				.findLast(
					(each) =>
						each.setup.a === reference &&
						each.setup.b === version &&
						holds(each),
				) ?? workedOn)
		: workedOn;
}

/**
 * Where a sample was made: another experiment's, kept; `finish`'s, on the cases that confirm a version; else `try`'s.
 */
function madeWhere(
	records: Records,
	{ n, setup }: ExperimentRecord,
	sample: SampleRecord,
): string {
	const { id, caseName, at } = sample;
	const when = localTimeText(at);
	if (!id.startsWith(ownPrefix(n))) {
		// V7-6: another experiment's, kept: what that experiment says of it, after its name (`from exp:1 start …`)
		const madeIn = id.split("/")[0] ?? "";
		const its = records.experiments.get(Number(madeIn.slice("exp:".length)));
		const said = its ? madeWhere(records, its, sample) : when;
		return `from ${madeIn} ${said.replace(/^replayed in /, "")}`;
	}
	const isTried = (each: string) => wantedOf(setup, each).has(caseName);
	const isConfirmed = (each: string) =>
		confirmingOn(setup, each).has(caseName) && !isTried(each);
	return `replayed in ${setup.versions.some(isConfirmed) ? "finish" : "try"} ${when}`;
}

const numberOf = ({ id }: SampleRecord) => Number(id.split("/").at(-1)) || 0;

/** What a judge read of a sample, else the step's own output. */
function readOf(
	records: Records,
	{ comparison }: CaseShown,
	sample: SampleRecord,
	{ n, setup }: ExperimentRecord,
): string {
	if (sample.failed) return `failed: ${sample.failed}`;
	const read = comparison && readTextsOf(comparison.setup, sample.id);
	if (read?.length)
		return read
			.map(({ readings, text }) =>
				read.length > 1 ? `(${readings.join(", ")})\n${text}` : text,
			)
			.join("\n");
	return outputsOf(records, { n, setup }, [sample]).get(sample.id) ?? "";
}

/** The output of the step worked on in each sample, by id, as a judge will read it. */
export function outputsOf(
	records: Records,
	{ n, setup }: Pick<ExperimentRecord, "n" | "setup">,
	samples: readonly SampleRecord[],
): Map<string, string> {
	const { workOn, read: reader } = setup.file.read;
	return Compare.asRead(
		records,
		samples,
		[workOn.step ?? workOn.graph],
		reader ? { experiment: n, reader } : undefined,
	);
}

/** Each question's answer on this pair, in the versions' names, the original's own two in their replays', each with the
 * reason given for it. */
function answerLines(
	records: Records,
	{ answers, itself, ...shown }: CaseShown,
) {
	const reference = itself?.a ?? shown.reference;
	const version = itself?.b ?? shown.version;
	const judgedIn = itself?.in ?? shown.comparison;
	const toJudge = judgedIn && stillToJudge(records, judgedIn);
	const noneOf = (reading: string) =>
		toJudge?.has(`${itself?.id ?? shown.pair?.id}\n${reading}`)
			? "not judged yet"
			: "not answered";
	const whyOf = (its: readonly PairJudgement[]) =>
		[
			...new Set(
				its.flatMap(({ why, shownFirst }) =>
					why
						? [
								shownFirst
									? reasonWithLetters(why, shownFirst, reference, version)
									: why,
							]
						: [],
				),
			),
		].join(" · ");
	return [...Map.groupBy(answers, (each) => each.reading)].map(
		([reading, its]) => {
			const picks = its.filter((each) => each.side === "pair");
			if (picks.length) {
				const chosen = picks.map(({ value }) =>
					value === 1 ? reference : value === 0 ? version : "neither",
				);
				const why = whyOf(picks);
				// T146, V6-3: where the pair's two judgments disagreed, the two picks said once, in disagreedWordsOf's order
				const picked =
					disagreedWordsOf(ordersOf(picks), reference, version) ??
					[...new Set(chosen)].join(", then ");
				return `  ${reading}: ${picked}${why ? ` · ${why}` : ""}`;
			}
			const read =
				itself && !itself.b ? (["a"] as const) : (["a", "b"] as const);
			const sides = read.map((side) => {
				const own = its.filter(
					(each) => each.side === side || each.side === "both",
				);
				const why = whyOf(own);
				return `${side === "a" ? reference : version} ${own[0] ? answerWords(own[0]) : noneOf(reading)}${why ? ` (${why})` : ""}`;
			});
			return `  ${reading}: ${sides.join(" · ")}`;
		},
	);
}

function answerWords({ grader, value }: PairJudgement): string {
	if (grader === "single") return String(value);
	const [yes, no] =
		grader === "yes or no" ? ["yes", "no"] : ["passes", "fails"];
	if (value === 1) return yes ?? "";
	return value === 0 ? (no ?? "") : `${Math.round(100 * value)} % right`;
}

/** A call's raw answer: its texts as they are, anything else it holds as JSON. */
export function rawAnswer(response: unknown): string {
	const { parts, content } = (response ?? {}) as {
		parts?: unknown;
		content?: unknown;
	};
	const held = parts ?? content ?? response;
	return (Array.isArray(held) ? held : [held])
		.map((part) =>
			part?.type === "text" ? String(part.text) : asText(part ?? ""),
		)
		.join("\n");
}

/** `in 3461 (3400 from cache, 12 written) out 519 · $0.00029`, its price checkable by hand (T48); a call that never answered
 * was not billed; one answered without counts, priced from an estimate of them. */
function tokensText(call: SampleCallRecord): string {
	const usage = call.usage as {
		input?: number | null;
		output?: number | null;
		read?: number;
		written?: number;
		estimated?: true;
	} | null;
	if (usage === null)
		return "never answered (refused by the API, or the run cut): not billed, $0";
	const cache = [
		usage.read ? `${usage.read} from cache` : "",
		usage.written ? `${usage.written} written to it` : "",
	].filter(Boolean);
	const cost = call.cost === null ? "no price" : moneyText(call.cost);
	return `in ${usage.input ?? "?"}${cache.length ? ` (${cache.join(", ")})` : ""} out ${usage.output ?? "?"} · ${cost}${usage.estimated ? " estimated: answered without token counts" : ""}`;
}

/** A call's head and raw answer; `wholeAt`, the line that shows the answer whole where it is cut. */
function callLines(
	call: SampleCallRecord,
	at: number,
	wholeAt?: string,
): string[] {
	const response = call.response as
		| { stopReason?: unknown; stop_reason?: unknown }
		| undefined;
	const stopped = response?.stopReason ?? response?.stop_reason;
	return [
		`  call ${at + 1} ${call.label ?? call.node} · ${call.model ?? "model unknown"}${call.effort ? ` · effort ${call.effort}` : ""} · ${tokensText(call)}${stopped ? ` · stopped: ${String(stopped)}` : ""}`,
		...(response
			? block(rawAnswer(response), wholeAt)
			: ["    its raw answer was not recorded"]),
	];
}

/** What a call was sent, message by message; a captured one's whole request. */
const sentText = (request: unknown): string =>
	Array.isArray(request)
		? request
				.map((each) => `${each?.role ?? "message"}: ${rawAnswer(each)}`)
				.join("\n")
		: asText(request);

/** One model call behind an output, alone: what it was sent, what it answered. */
export function callShownLines(
	shown: CaseShown,
	at: number,
): string[] | undefined {
	const { version, sample, replay, case: name } = shown;
	const call = sample.calls[at - 1];
	if (!call) return undefined;
	const [head = "", ...answered] = callLines(call, at - 1);
	return [
		`${version}/${name}/${replay}`,
		head,
		...sentCallLines(shown, at),
		"  sent",
		...(call.request
			? block(sentText(call.request))
			: ["    its request was not recorded"]),
		"  answered",
		...answered,
	];
}

/** Fewer lines than this, or shorter, are printed again: a gap would cost the reader more. */
const LEAST_AGAIN = 3;
const LEAST_AGAIN_CHARS = 200;

/** The lines, those printed before counted: readers overlap, and both sides often hold the same source. */
function onceIn(printed: Set<string>, lines: readonly string[]): string[] {
	const runs: { isAgain: boolean; lines: string[] }[] = [];
	for (const line of lines) {
		const isAgain = printed.has(line);
		const run = runs.at(-1);
		if (run?.isAgain === isAgain) run.lines.push(line);
		else runs.push({ isAgain, lines: [line] });
	}
	for (const line of lines) printed.add(line);
	return runs.flatMap(({ isAgain, lines: its }) =>
		isAgain &&
		its.length >= LEAST_AGAIN &&
		its.join("").length >= LEAST_AGAIN_CHARS
			? [`    … ${its.length} lines as above`]
			: its,
	);
}

/** What each reader gave, both sides beside each other, in the criteria's order; none unless each was read on both. */
function readBesideOf({ comparison, sample, against }: CaseShown) {
	if (!comparison || !against) return [];
	const its = readTextsOf(comparison.setup, against.id);
	const others = readTextsOf(comparison.setup, sample.id);
	const placeOf = (readings: readonly string[]) =>
		comparison.setup.criteria.findIndex(({ name }) => readings.includes(name));
	const beside = its
		.toSorted((one, other) => placeOf(one.readings) - placeOf(other.readings))
		.flatMap(({ readings, text }) => {
			const other = others.find((each) =>
				each.readings.some((name) => readings.includes(name)),
			);
			return other ? [{ readings, before: text, after: other.text }] : [];
		});
	return beside.length === its.length && its.length === others.length
		? beside
		: [];
}

/** A pair says what its judges chose and read; what its calls were sent and answered, by the lines that show it. */
export function shownLines(
	records: Records,
	shown: CaseShown,
	experiment: ExperimentRecord,
): string[] {
	const { sample, against, reference, version, replay, of } = shown;
	const refused = sample.calls.filter(({ usage }) => usage === null).length;
	const printed = new Set<string>();
	const byReader = readBesideOf(shown);
	const read = (of: SampleRecord) =>
		onceIn(printed, block(readOf(records, shown, of, experiment)));
	const address = `${version}/${shown.case}/${replay}`;
	const beside =
		shown.isAgainstAsked && reference !== version
			? ["--against", reference]
			: [];
	return [
		`${version}/${shown.case} · replay ${replay} of ${of} · ${shown.made}`,
		...(reference === version ? [] : [`  ${version} against ${reference}`]),
		...sentHead(shown, gbenchLine("show", address, ...beside, "--sent")),
		...answerLines(records, shown),
		...(byReader.length > 1
			? byReader.flatMap(({ readings, before, after }) => [
					`  read for ${readings.join(", ")}`,
					`   ${reference}`,
					...onceIn(printed, block(before)),
					`   ${version}`,
					...onceIn(printed, block(after)),
				])
			: [
					...(against ? [`  ${reference}`, ...read(against)] : []),
					`  ${version}`,
					...read(sample),
				]),
		...onceIn(printed, finalLines(shown, experiment)),
		...(against
			? sample.calls.length
				? [
						`  ${plural(sample.calls.length, "call")} of ${version}${refused ? `, ${refused} never answered` : ""}, answered beside ${reference}'s: ${gbenchLine("show", address, ...beside, "--calls", "all")}`,
					]
				: []
			: ownCallLines(shown)),
	];
}

/** With no other side to read them beside. */
const ownCallLines = ({ version, sample, replay, case: name }: CaseShown) =>
	sample.calls.length
		? [
				`  calls of ${version}`,
				...sample.calls.flatMap((call, at) =>
					callLines(
						call,
						at,
						gbenchLine("show", `${version}/${name}/${replay}/${at + 1}`),
					),
				),
			]
		: [];

/** What each side came to at the final step, where the replays run on to one. */
function finalLines(
	{ sample, against, reference, version }: CaseShown,
	{ setup }: ExperimentRecord,
): string[] {
	const finalStep = setup.file && finalStepOf(setup.file.read);
	if (!finalStep) return [];
	const sideOf = (name: string, of: SampleRecord | undefined) => {
		const found = of?.nodes.find(({ node }) => node === finalStep);
		return found
			? [`  ${name} at ${finalStep}`, ...block(asText(found.output))]
			: [];
	};
	return [...sideOf(reference, against), ...sideOf(version, sample)];
}

/** One case as `--json` carries it, whichever verb shows it, judged or not: `answers` is empty before any judge. */
export const caseData = (shown: CaseShown) => ({
	sample: shown.sample,
	...(shown.against ? { against: shown.against } : {}),
	answers: shown.answers,
	...sentData(shown),
});
