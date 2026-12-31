// What changed in what each model call was sent, the other side's replay against the version's: said by every `show` of a
// pair, as the page's "Sent: original vs v6" says it (pair-view.tsx). The judges never read it.
import {
	callsByStep,
	requestText,
	type VerbAnswer,
} from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import type { Records, SampleCallRecord } from "../records";
import { textDiff } from "./output-diff";
import type { CaseShown } from "./show-case";

/** Shorter words are found anywhere, so say nothing of where a line came from. */
const LEAST_PASSED_ON = 16;
/** A line with more than this beside what was shown above is printed all the same: its own words are not yet said. */
const MOST_AROUND = 80;

interface SentLine {
	mark: "-" | "+";
	text: string;
	/** The earlier call of its own side's replay whose answer holds words of this line. */
	from?: number;
	/** Those words. */
	carries?: string[];
}

interface SentCall {
	/** The version's call, from 1; none where the other side alone made it. */
	call?: number;
	/** The other side's. */
	againstCall?: number;
	name: string;
	/** The side that alone made it. */
	only?: string;
	/** The sides whose request was not recorded. */
	unrecorded?: string[];
	added: number;
	removed: number;
	lines: SentLine[];
}

export interface Sent {
	against: string;
	version: string;
	changed: number;
	/** The calls both sides made. */
	of: number;
	calls: SentCall[];
}

const jsonIn = (text: string): object | undefined => {
	try {
		const value: unknown = JSON.parse(text);
		return typeof value === "object" && value !== null ? value : undefined;
	} catch {
		return undefined;
	}
};

/** Every line of every string an answer holds, a JSON one read into its strings. */
function wordsOf(value: unknown): string[] {
	if (typeof value === "string") {
		const held = jsonIn(value);
		if (held) return wordsOf(held);
		const fenced = /```(?:json)?\s*\n([\s\S]*?)\n\s*```/.exec(value)?.[1];
		return [
			...value.split(/\r?\n/),
			...wordsOf((fenced && jsonIn(fenced)) || []),
		];
	}
	if (typeof value !== "object" || value === null) return [];
	return Object.entries(value).flatMap(([key, each]) =>
		["type", "id", "signature"].includes(key) ? [] : wordsOf(each),
	);
}

function passedOnBy({ response }: SampleCallRecord): string[] {
	const { parts, content } = (response ?? {}) as {
		parts?: unknown;
		content?: unknown;
	};
	const words = wordsOf(parts ?? content ?? response).map((each) =>
		each.trim(),
	);
	return [...new Set(words.filter((each) => each.length >= LEAST_PASSED_ON))];
}

/** A request's line with its JSON escapes undone. */
export const plain = (line: string) =>
	line.replace(/\\(["\\/])/g, "$1").replace(/\\t/g, "\t");

/** Where a changed line of the call at `at` came from: the earliest call before it whose answer it holds words of. */
function sourceOf(
	text: string,
	answers: readonly string[][],
	at: number,
): Pick<SentLine, "from" | "carries"> {
	const read = plain(text);
	for (let call = 0; call < at; call++) {
		const carries = (answers[call] ?? []).filter(
			(words) => text.includes(words) || read.includes(words),
		);
		if (carries.length) return { from: call + 1, carries };
	}
	return {};
}

/** The two replays set beside each other, and whose they are. */
export type SentPair = Pick<
	CaseShown,
	"sample" | "against" | "reference" | "version"
>;

/** None for a replay alone: the original's own, or one the other side has no replay beside. */
export function sentOf({
	sample,
	against,
	reference,
	version,
}: SentPair): Sent | undefined {
	if (!against || reference === version) return undefined;
	const [before, after] = [against.calls, sample.calls];
	const answers = { "-": before.map(passedOnBy), "+": after.map(passedOnBy) };
	const calls = callsByStep(before, after)
		.flatMap(({ pairs }) => pairs)
		// in the order the version's ran; one the other side alone made, where it ran there
		.toSorted(
			(one, next) =>
				(one.b?.at ?? (one.a?.at ?? 0) - 0.5) -
				(next.b?.at ?? (next.a?.at ?? 0) - 0.5),
		)
		.map(({ a, b }): SentCall => {
			const call = (b ?? a)?.call as SampleCallRecord;
			const head: SentCall = {
				...(b ? { call: b.at + 1 } : {}),
				...(a ? { againstCall: a.at + 1 } : {}),
				name: call.label ?? call.node,
				added: 0,
				removed: 0,
				lines: [],
			};
			if (!a || !b) return { ...head, only: b ? version : reference };
			const unrecorded = [
				...(a.call.request === undefined ? [reference] : []),
				...(b.call.request === undefined ? [version] : []),
			];
			if (unrecorded.length) return { ...head, unrecorded };
			const lines = textDiff(
				requestText(a.call.request),
				requestText(b.call.request),
			).changed.map(({ mark, text }): SentLine => {
				const side = mark as SentLine["mark"];
				return {
					mark: side,
					text,
					...sourceOf(text, answers[side], side === "-" ? a.at : b.at),
				};
			});
			const count = (mark: string) =>
				lines.filter((each) => each.mark === mark).length;
			return { ...head, added: count("+"), removed: count("-"), lines };
		});
	const both = calls.filter((each) => !each.only);
	return {
		against: reference,
		version,
		changed: both.filter(({ lines }) => lines.length).length,
		of: both.length,
		calls,
	};
}

const nameOf = (
	{ call, againstCall, name }: SentCall,
	{ against }: Sent,
): string => {
	if (call === undefined) return `${against}'s call ${againstCall} ${name}`;
	const other =
		againstCall !== undefined && againstCall !== call
			? `, ${against}'s call ${againstCall}`
			: "";
	return `call ${call} ${name}${other}`;
};

const factOf = ({ only, unrecorded, added, removed, lines }: SentCall) => {
	if (only) return `only in ${only}`;
	if (unrecorded)
		return `${unrecorded.map((side) => `${side}'s`).join(" and ")} request not recorded`;
	return lines.length ? `+${added} -${removed}` : "unchanged";
};

/** Words passed on already printed, by side, for the calls after. */
type Said = Record<SentLine["mark"], Set<string>>;

function isSaid({ mark, text, carries }: SentLine, said: Said): boolean {
	if (!carries?.every((words) => said[mark].has(words))) return false;
	const around = carries.reduce(
		(rest, words) => rest.replace(words, ""),
		plain(text),
	);
	return around.trim().length <= MOST_AROUND;
}

/** A call's changed lines, neighbours of one source under its name, those said above counted. */
function linesOf({ lines }: SentCall, said: Said): string[] {
	const runs: { lines: SentLine[]; isAbove: boolean }[] = [];
	for (const line of lines) {
		const isAbove = isSaid(line, said);
		const run = runs.at(-1);
		const [first] = run?.lines ?? [];
		if (
			run &&
			run.isAbove === isAbove &&
			first?.from === line.from &&
			// with no source, or said above, a run keeps to one side
			((!isAbove && line.from !== undefined) || first?.mark === line.mark)
		)
			run.lines.push(line);
		else runs.push({ lines: [line], isAbove });
	}
	for (const { mark, carries = [] } of lines)
		for (const words of carries) said[mark].add(words);
	return runs.flatMap(({ lines: its, isAbove }) => {
		const [{ mark, from } = { mark: "+" }] = its;
		if (isAbove)
			return [
				`${mark} ${plural(its.length, "line")} from call ${from}, shown above`,
			];
		const written = its.map((each) => `${each.mark} ${each.text}`);
		return from === undefined
			? written
			: [`from call ${from}:`, ...written.map((each) => `  ${each}`)];
	});
}

const indented = (lines: string[]) => lines.map((line) => `  ${line}`);

const headOf = ({ against, version }: Sent) => `Sent: ${against} vs ${version}`;

/** That section's first line, and what prints it whole. */
export function sentHead(shown: SentPair, whole: string): string[] {
	const [head] = sentLines(shown);
	return head ? [sentOf(shown)?.changed ? `${head}: ${whole}` : head] : [];
}

/** The section of a case: each changed call in the order they ran, the unchanged ones one line in all. */
export function sentLines(shown: SentPair): string[] {
	const sent = sentOf(shown);
	if (!sent?.calls.length) return [];
	const { calls, changed, of, against, version } = sent;
	const alone = [against, version].flatMap((side) => {
		const { length } = calls.filter(({ only }) => only === side);
		return length ? [`${length} only in ${side}`] : [];
	});
	const said: Said = { "-": new Set(), "+": new Set() };
	const isSame = (each: SentCall) =>
		!each.only && !each.unrecorded && !each.lines.length;
	const same = calls.filter(isSame);
	return indented([
		[
			headOf(sent),
			`${changed} of ${plural(of, "call")} changed`,
			...alone,
		].join(" · "),
		...indented([
			...calls
				.filter((each) => !isSame(each))
				.flatMap((each) => [
					`${nameOf(each, sent)} · ${factOf(each)}`,
					...indented(linesOf(each, said)),
				]),
			// all of them the same: the head has said so
			...(same.length && same.length < calls.length
				? [
						`${same.length} unchanged (${same.map(({ call }) => call).join(", ")})`,
					]
				: []),
		]),
	]);
}

/** The same of one call of the version, from 1. */
export function sentCallLines(shown: CaseShown, at: number): string[] {
	const sent = sentOf(shown);
	const found = sent?.calls.find(({ call }) => call === at);
	if (!sent || !found) return [];
	return indented([
		headOf(sent),
		...indented([
			`${nameOf(found, sent)} · ${factOf(found)}`,
			...indented(linesOf(found, { "-": new Set(), "+": new Set() })),
		]),
	]);
}

/** As `--json` carries it: every call, each changed line with the call it came from. */
export function sentData(shown: SentPair, at?: number): { sent?: Sent } {
	const sent = sentOf(shown);
	if (!sent) return {};
	return {
		sent: {
			...sent,
			calls: sent.calls
				.filter(({ call }) => at === undefined || call === at)
				.map((each) => ({
					...each,
					lines: each.lines.map(({ carries: _, ...line }) => line),
				})),
		},
	};
}

/**
 * `show compare:<n>/p<k>` with the same section under its head, which names both sides whether judging is open or not:
 * the answer as it is where it shows no pair, or a replay of it is held no more.
 */
export function withSentOfPair(
	{ comparisons, samples }: Pick<Records, "comparisons" | "samples">,
	address: string,
	answer: VerbAnswer,
): VerbAnswer {
	const [, n, pairId] = /^compare:(\d+)\/([^/]+)$/.exec(address) ?? [];
	const setup = comparisons.get(Number(n))?.setup;
	const pair = setup?.pairs.find(({ id }) => id === pairId);
	const against = pair && samples.get(pair.a);
	const sample = pair && samples.get(pair.b);
	if (!setup || !against || !sample) return answer;
	const sides = { reference: setup.a, version: setup.b, against, sample };
	const [head = "", ...answers] = answer.text.split("\n");
	return {
		...answer,
		text: [head, ...sentLines(sides), ...answers].join("\n"),
		data: { ...(answer.data as object), ...sentData(sides) },
	};
}
