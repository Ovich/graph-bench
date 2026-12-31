// `gbench show <version>/<case>[/<replay>] --calls` (runs-cases-waves#D30): a replay's model calls beside those of the
// replay it is judged against, those answered otherwise alone; `--calls all`, every answer whole, in the order they ran.
import { callsByStep, EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type { VerbContext } from "../lib/verb-handler";
import type { ExperimentRecord, Records, SampleCallRecord } from "../records";
import {
	charsAsked,
	maxRefused,
	type Part,
	partsWithin,
	widerLine,
} from "./answer-parts";
import { changedLines, textDiff } from "./output-diff";
import { originalIn } from "./reading/experiment-state";
import { shortList } from "./reading/short-list";
import { sentData, sentLines } from "./sent-changes";
import { block, type CaseShown, caseOf, rawAnswer } from "./show-case";

/** A call in its place on its side, from 1; its answer, or why there is none. */
interface CallThere {
	number: number;
	step: string;
	answer?: string;
	without?: string;
}

/** A call of the version and the one of the other side at the same step, as many times in. */
interface CallsBeside {
	its?: CallThere | undefined;
	other?: CallThere | undefined;
	isOtherwise: boolean;
}

function callThere(
	placed: { call: SampleCallRecord; at: number } | undefined,
): CallThere | undefined {
	if (!placed) return undefined;
	const { call, at } = placed;
	const there = { number: at + 1, step: call.label ?? call.node };
	return call.response === undefined
		? {
				...there,
				without: call.usage === null ? "never answered" : "was not kept",
			}
		: { ...there, answer: rawAnswer(call.response) };
}

/** The calls of both sides, in the order the version's ran; one the other side alone has, where it ran there. */
function callsBeside({ sample, against }: CaseShown): CallsBeside[] {
	return callsByStep(against?.calls ?? [], sample.calls)
		.flatMap(({ pairs }) => pairs)
		.map(({ a, b }) => {
			const [other, its] = [callThere(a), callThere(b)];
			return {
				its,
				other,
				at: b?.at ?? (a?.at ?? 0) - 0.5,
				isOtherwise:
					its?.answer !== undefined &&
					other?.answer !== undefined &&
					its.answer !== other.answer,
			};
		})
		.toSorted((one, next) => one.at - next.at);
}

/** `v1/r3/2 · against original/r3/2 · 5 calls, 2 answered otherwise (3, 5)`. */
export function callsHead(shown: CaseShown): string {
	const { version, case: name, replay, reference, againstReplay } = shown;
	const otherwise = callsBeside(shown).flatMap(({ its, isOtherwise }) =>
		isOtherwise && its ? [its.number] : [],
	);
	return [
		`${version}/${name}/${replay}`,
		`against ${reference}/${name}/${againstReplay}`,
		`${plural(shown.sample.calls.length, "call")}, ${otherwise.length ? `${otherwise.length} answered otherwise (${otherwise.join(", ")})` : "none answered otherwise"}`,
	].join(" · ");
}

/** The first line two answers differ on, from 1. */
function firstOtherLine(one: string, other: string): number {
	const [its, others] = [one, other].map((text) => text.split(/\r?\n/)) as [
		string[],
		string[],
	];
	return its.findIndex((line, at) => line !== others[at]) + 1 || its.length + 1;
}

/** The changed lines, whose they are said on the first of each side. */
function sidesLines(
	{ version, reference }: CaseShown,
	before: string,
	after: string,
): string[] {
	const { changed } = textDiff(before, after);
	const firstOf = (mark: string) =>
		changed.findIndex((each) => each.mark === mark);
	const [removed, added] = [firstOf("-"), firstOf("+")];
	return changedLines(
		changed.map((each, at) =>
			at === removed || at === added
				? {
						...each,
						text: `${each.text} (${at === removed ? reference : version})`,
					}
				: each,
		),
	);
}

function callPart(
	shown: CaseShown,
	{ its, other, isOtherwise }: CallsBeside,
	isAll: boolean,
): Part | undefined {
	const { version, case: name, replay, reference, againstReplay } = shown;
	const number =
		its && other && its.number !== other.number
			? `, ${reference}'s call ${other.number}`
			: "";
	const headOf = (...more: string[]) =>
		[
			its
				? `call ${its.number} ${its.step}${number}`
				: `${reference}'s call ${other?.number} ${other?.step}`,
			...(its
				? other
					? []
					: [`only in ${version}`]
				: [`only in ${reference}`]),
			...[
				[version, its],
				[reference, other],
			].flatMap(([side, call]) =>
				typeof call === "object" && call.without
					? [
							`${side}'s ${call.without === "never answered" ? "" : "answer "}${call.without}`,
						]
					: [],
			),
			...more,
		].join(" · ");
	const address = its
		? `${version}/${name}/${replay}/${its.number}`
		: `${reference}/${name}/${againstReplay}/${other?.number}`;
	if (isAll) {
		const isSame = its?.answer !== undefined && its.answer === other?.answer;
		return {
			address,
			head: headOf(...(isSame ? ["the same on both"] : [])),
			lines: isSame
				? block(its.answer ?? "")
				: (
						[
							[reference, other],
							[version, its],
						] as const
					).flatMap(([side, call]) =>
						call?.answer === undefined
							? []
							: [`  ${side}`, ...block(call.answer)],
					),
		};
	}
	if (isOtherwise) {
		const [before = "", after = ""] = [other?.answer, its?.answer];
		return {
			address,
			head: headOf(`line ${firstOtherLine(after, before)}`),
			lines: sidesLines(shown, before, after),
		};
	}
	return its?.answer !== undefined && other?.answer !== undefined
		? undefined
		: { address, head: headOf(), lines: [] };
}

/** A part a call: those answered otherwise, or on one side alone; `isAll`, every one, its answers whole. */
export const callParts = (shown: CaseShown, isAll: boolean): Part[] =>
	callsBeside(shown).flatMap((each) => callPart(shown, each, isAll) ?? []);

export function callsAnswer(
	context: VerbContext<Records>,
	experiment: ExperimentRecord,
	{
		version,
		name,
		replay,
		against,
	}: {
		version: string;
		name: string;
		replay?: number;
		/** Whom to set it beside, where it isn't what the version is judged against now. */
		against?: string;
	},
	{ calls, max }: { calls: string | true; max?: string | boolean | undefined },
): VerbAnswer {
	const { records } = context;
	const typed = [version, name, replay].filter(Boolean).join("/");
	const isAll = calls === "all";
	if (!isAll && calls !== true)
		return refused(
			context,
			"show",
			`--calls takes all, or nothing: not ${calls}`,
			[gbenchLine("show", typed, "--calls", "all")],
		);
	if (version === originalIn(records, experiment))
		return refused(
			context,
			"show",
			"the original is what the others are set beside: --calls reads a version's",
			[gbenchLine("show", typed)],
		);
	const shown = caseOf(
		records,
		experiment,
		version,
		name,
		replay,
		against,
	) as CaseShown;
	const address = `${version}/${name}/${shown.replay}`;
	const beside = against ? ["--against", against] : [];
	const words = [
		"show",
		address,
		...beside,
		"--calls",
		...(isAll ? ["all"] : []),
	];
	const chars = charsAsked(max);
	if (chars === undefined) return maxRefused(context, max, words);
	if (!shown.against)
		return refused(
			context,
			"show",
			`${shown.reference} has no replay of ${name} to set beside it`,
			[gbenchLine("show", address)],
		);
	const parts = callParts(shown, isAll);
	const { lines, whole } = partsWithin(parts, chars);
	const left = parts.slice(whole).map((each) => each.address);
	return {
		...answerOf(
			context,
			"show",
			[
				callsHead(shown),
				...sentLines(shown),
				...lines,
				...(left.length ? [`… not whole here: ${shortList(left)}`] : []),
			].join("\n"),
			[
				...(left.length ? [widerLine(words, chars)] : []),
				...(isAll
					? []
					: [gbenchLine("show", address, ...beside, "--calls", "all")]),
				gbenchLine("show", address, ...beside),
			],
			EXIT.done,
			{
				version,
				against: `${shown.reference}/${name}/${shown.againstReplay}`,
				calls: parts.slice(0, whole),
				...sentData(shown),
			},
		),
		truncated: left.length > 0,
	};
}
