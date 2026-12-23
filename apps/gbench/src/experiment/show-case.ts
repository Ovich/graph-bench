// One case of a version, whole: both outputs as the judges read them, what they chose and why, and each model call's raw
// answer. Where no replay is named it is the one that lost on the most questions.
import {
	conversationHeadWordsOf,
	disagreedWordsOf,
	type PairJudgement,
	reasonInNames,
} from "@graph-bench/contracts";
import { experimentLabellingOf } from "../cases";
import { Compare, ordersOf, pairAnswersOf, readTextsOf } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { localTimeText } from "../lib/local-time";
import { moneyText } from "../lib/money-text";
import type {
	ComparisonRecord,
	DrawnPair,
	ExperimentRecord,
	Records,
	SampleCallRecord,
	SampleRecord,
} from "../records";
import { originalIn, ownPrefix, samplesOf } from "./experiment-state";
import { finalStepOf } from "./final-step";
import { comparisonOf } from "./verdict-words";

/** A model call's raw answer printed up to here among a case's lines; the call alone shows it whole. */
const SHOWN_MOST = 4_000;

/**
 * Text indented under its label, whole; C3-7: cut at SHOWN_MOST only where `wholeAt` names the exact line that shows it
 * whole (a call's answer within its case).
 */
const block = (text: string, wholeAt?: string): string[] => {
	const shown =
		wholeAt && text.length > SHOWN_MOST
			? `${text.slice(0, SHOWN_MOST)}\n… ${text.length - SHOWN_MOST} characters more, whole with ${wholeAt}`
			: text;
	return shown.split("\n").map((line) => `    ${line}`);
};

const asText = (value: unknown): string =>
	typeof value === "string" ? value : JSON.stringify(value, null, 2);

/** On how many questions the second version lost this pair. */
function lossesOf(answers: readonly PairJudgement[]): number {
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
	/** Its business-case label (sequential-testing #D17), as the page's case head says it. */
	label?: string;
	/** Its conversation as the page's ConversationHead heads it: its key, label, turns and when recorded. */
	conversation?: {
		key: string;
		label: string;
		turns?: number;
		recordedAt?: string;
	};
	/** Which replay, of how many. */
	replay: number;
	of: number;
	/** Where the sample was made: `replayed in finish 2026-12-22 03:41`, `from start …`, `from exp:3 …` (T54). */
	made: string;
	sample: SampleRecord;
	against?: SampleRecord;
	answers: PairJudgement[];
	comparison?: ComparisonRecord;
	pair?: DrawnPair;
}

export function caseOf(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	name: string,
	replay?: number,
): CaseShown | undefined {
	// every replay of the case: those worked on, then those `finish` made on the conversations held back (T48)
	const on = (of: string) =>
		[false, true].flatMap((isFresh) =>
			samplesOf(records, experiment.n, of, isFresh)
				.filter((each) => each.caseName === name)
				.sort((one, other) => numberOf(one) - numberOf(other)),
		);
	const samples = on(version);
	if (!samples.length) return undefined;
	const original = originalIn(records, experiment);
	const comparison =
		version === original
			? undefined
			: holding(records, experiment, original, version, name);
	const pairs = (comparison?.setup.pairs ?? [])
		.filter((pair) => pair.case === name)
		.map((pair) => ({
			pair,
			answers:
				(comparison && pairAnswersOf(records, comparison, pair.id)) ?? [],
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
	const found = pairs.find(({ pair }) => pair.b === sample.id);
	const against = found
		? records.samples.get(found.pair.a)
		: version === original
			? undefined
			: on(original)[0];
	const labelling = experimentLabellingOf(records, experiment);
	const label = labelling.labelOf(name);
	const head = labelling.conversationHeads.find(({ cases }) =>
		cases.includes(name),
	);
	return {
		version,
		case: name,
		...(label ? { label } : {}),
		...(head
			? {
					conversation: {
						key: head.key,
						label: head.label,
						...(head.turns === undefined ? {} : { turns: head.turns }),
						...(head.recordedAt ? { recordedAt: head.recordedAt } : {}),
					},
				}
			: {}),
		replay: index + 1,
		of: samples.length,
		made: madeWhere(records, experiment, sample, original),
		sample,
		...(against ? { against } : {}),
		answers: found?.answers ?? [],
		...(comparison ? { comparison } : {}),
		...(found ? { pair: found.pair } : {}),
	};
}

/** The version's comparison with the original that holds the case: on those worked on, else what confirmed it. */
function holding(
	records: Records,
	experiment: ExperimentRecord,
	original: string,
	version: string,
	name: string,
): ComparisonRecord | undefined {
	const holds = ({ setup }: ComparisonRecord) =>
		setup.pairs.some((pair) => pair.case === name);
	const workedOn = comparisonOf(records, experiment, original, version);
	return workedOn && !holds(workedOn)
		? (records.comparisons
				.of(experiment.n)
				.findLast(
					(each) =>
						each.setup.a === original &&
						each.setup.b === version &&
						holds(each),
				) ?? workedOn)
		: workedOn;
}

/**
 * Where a sample was made: another experiment's, kept; `finish`'s, on the conversations held back or made anew to
 * confirm on; the original's before
 * any version of its case was tried, `start`'s; else `try`'s.
 */
function madeWhere(
	records: Records,
	{ n, setup }: ExperimentRecord,
	sample: SampleRecord,
	original: string,
): string {
	const { id, version, caseName, at } = sample;
	const when = localTimeText(at);
	if (!id.startsWith(ownPrefix(n))) {
		// V7-6: another experiment's, kept: what that experiment says of it, after its name (`from exp:1 start …`)
		const madeIn = id.split("/")[0] ?? "";
		const its = records.experiments.get(Number(madeIn.slice("exp:".length)));
		const said = its
			? madeWhere(records, its, sample, originalIn(records, its))
			: when;
		return `from ${madeIn} ${said.replace(/^(?:from|replayed in) /, "")}`;
	}
	if (setup.fresh?.includes(id) || setup.cases.test?.includes(caseName))
		return `replayed in finish ${when}`;
	const firstTried = records.experiments
		.held(n)
		.filter((each) => each.caseName === caseName && each.version !== original)
		.flatMap((each) => records.samples.get(each.sampleId)?.at ?? [])
		.sort()[0];
	return version === original && (!firstTried || at < firstTried)
		? `from start ${when}`
		: `replayed in try ${when}`;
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
	const { workOn, read: reader } = setup.file.read;
	return Compare.asRead(
		records,
		sample,
		[workOn.step ?? workOn.graph],
		reader ? { experiment: n, reader } : undefined,
	);
}

/** Each question's answer on this pair, in the versions' names, each with the reason given for it. */
function answerLines({ answers, version }: CaseShown, original: string) {
	const whyOf = (its: readonly PairJudgement[]) =>
		[
			...new Set(
				its.flatMap(({ why, shownFirst }) =>
					why ? [reasonInNames(why, shownFirst, original, version)] : [],
				),
			),
		].join(" · ");
	return [...Map.groupBy(answers, (each) => each.reading)].map(
		([reading, its]) => {
			const picks = its.filter((each) => each.side === "pair");
			if (picks.length) {
				const chosen = picks.map(({ value }) =>
					value === 1 ? original : value === 0 ? version : "neither",
				);
				const why = whyOf(picks);
				// T146, V6-3: where the pair's two judgments disagreed, the two picks said once, in disagreedWordsOf's order
				const picked =
					disagreedWordsOf(ordersOf(picks), original, version) ??
					[...new Set(chosen)].join(", then ");
				return `  ${reading}: ${picked}${why ? ` · ${why}` : ""}`;
			}
			const sides = (["a", "b"] as const).map((side) => {
				const own = its.filter(
					(each) => each.side === side || each.side === "both",
				);
				const why = whyOf(own);
				return `${side === "a" ? original : version} ${answerWords(own[0], own[0]?.value)}${why ? ` (${why})` : ""}`;
			});
			return `  ${reading}: ${sides.join(" · ")}`;
		},
	);
}

function answerWords(of: PairJudgement | undefined, value?: number): string {
	if (value === undefined) return "not answered";
	if (of?.grader === "single") return String(value);
	const [yes, no] =
		of?.grader === "yes or no" ? ["yes", "no"] : ["passes", "fails"];
	if (value === 1) return yes ?? "";
	return value === 0 ? (no ?? "") : `${Math.round(100 * value)} % right`;
}

/** A call's raw answer: its texts as they are, anything else it holds as JSON. */
function rawAnswer(response: unknown): string {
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
	{ version, sample, replay, case: name }: CaseShown,
	at: number,
	/** The address as it heads the answer: `exp:<n>/` kept when typed with it (SH3-12). */
	heading: (address: string) => string = (address) => address,
): string[] | undefined {
	const call = sample.calls[at - 1];
	if (!call) return undefined;
	const [head = "", ...answered] = callLines(call, at - 1);
	return [
		heading(`${version}/${name}/${replay}`),
		head,
		"  sent",
		...(call.request
			? block(sentText(call.request))
			: ["    its request was not recorded"]),
		"  answered",
		...answered,
	];
}

export function shownLines(
	records: Records,
	shown: CaseShown,
	experiment: ExperimentRecord,
	original: string,
	/** The address as it heads the answer: `exp:<n>/` kept when typed with it (SH3-12). */
	heading: (address: string) => string = (address) => address,
): string[] {
	const { sample, against, version, replay, of } = shown;
	const read = (of: SampleRecord) =>
		block(readOf(records, shown, of, experiment));
	return [
		`${heading(`${version}/${shown.case}`)}${shown.label ? ` · ${shown.label}` : ""} · replay ${replay} of ${of} · ${shown.made}`,
		// its conversation, as the page's ConversationHead heads it (sequential-testing §4.1 item 6)
		...(shown.conversation
			? [
					`  conversation: ${shown.conversation.label}${conversationHeadWordsOf(shown.conversation)}`,
				]
			: []),
		...answerLines(shown, original),
		...(against ? [`  ${original}`, ...read(against)] : []),
		`  ${version}`,
		...read(sample),
		...finalLines(shown, experiment, original),
		...sample.calls.flatMap((call, at) =>
			callLines(
				call,
				at,
				gbenchLine("show", `${version}/${shown.case}/${replay}/${at + 1}`),
			),
		),
	];
}

/** What each side came to at the final step, where the replays run on to one. */
function finalLines(
	{ sample, against, version }: CaseShown,
	{ setup }: ExperimentRecord,
	original: string,
): string[] {
	const finalStep = setup.file && finalStepOf(setup.file.read);
	if (!finalStep) return [];
	const sideOf = (name: string, of: SampleRecord | undefined) => {
		const found = of?.nodes.find(({ node }) => node === finalStep);
		return found
			? [`  ${name} at ${finalStep}`, ...block(asText(found.output))]
			: [];
	};
	return [...sideOf(original, against), ...sideOf(version, sample)];
}

/** One case of a version in lines; nothing when it has no replay of it. */
export function caseLines(
	records: Records,
	experiment: ExperimentRecord,
	version: string,
	name: string,
): string[] {
	const shown = caseOf(records, experiment, version, name);
	return shown
		? shownLines(records, shown, experiment, originalIn(records, experiment))
		: [];
}
