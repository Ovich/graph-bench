// `gbench verdict v:<variant> keep|drop|next '<what holds>' [--by <peer>] [--agreed '<their words>']` (D16, D18, D19):
// a keep holds only with the person's yes; peers file blind and see the others' once filed.
import {
	EXIT,
	type VerbAnswer,
	type VerdictKind,
} from "@graph-bench/contracts";
import { refused } from "../lib/verb-answers";
import type { VerdictRecord } from "../records";
import { WAIT_LINE } from "./consts";
import { experimentOfVariant, lateMark } from "./experiment-late";
import { type ExperimentContext, roundsOf } from "./experiment-rounds";
import {
	type ExperimentVerbContext,
	experimentAnswer,
} from "./experiment-verbs";

const KINDS: readonly VerdictKind[] = ["keep", "drop", "next"];

export const verdictBy = (verdict: Pick<VerdictRecord, "by">): string =>
	verdict.by === "agent" ? "the agent" : verdict.by.peer;

/** A list of one variant's verdicts names each one's experiment when they span several (two questions, one variant). */
export const verdictLines = (
	context: ExperimentContext,
	verdicts: VerdictRecord[],
): string[] => {
	const several = new Set(verdicts.map((each) => each.experiment)).size > 1;
	return verdicts.map(
		(each) =>
			`${verdictLine(each)}${several ? `  exp:${each.experiment}` : ""}${lateMark(context, each)}`,
	);
};

export function verdictLine(verdict: VerdictRecord): string {
	const who =
		verdict.by === "agent" && verdict.agreedWords
			? "the agent and the person"
			: verdictBy(verdict);
	const state = verdict.state === "waiting" ? "  waiting on the person" : "";
	return `  ${verdict.kind}: ${verdict.what}  by ${who}${state}${verdict.agreedWords ? `  the person: "${verdict.agreedWords}"` : ""}`;
}

/** A peer's refiled verdict on a variant, under the same experiment, supersedes its earlier one in every view; the
 * earlier stays in the records, and a verdict under another experiment stands beside it. */
export function currentVerdicts(verdicts: VerdictRecord[]): VerdictRecord[] {
	return verdicts.filter(
		(each, i) =>
			each.by === "agent" ||
			!verdicts
				.slice(i + 1)
				.some(
					(later) =>
						later.by !== "agent" &&
						later.by.peer === (each.by as { peer: string }).peer &&
						later.variant === each.variant &&
						later.experiment === each.experiment,
				),
	);
}

/** D18: read `--by <peer>`, every verdict on the variant is hidden until that peer filed its own; without, all shown. */
export function visibleVerdicts(
	verdicts: VerdictRecord[],
	reader: string | undefined,
): VerdictRecord[] | "hidden" {
	if (reader === undefined) return verdicts;
	return verdicts.some(
		(verdict) => verdict.by !== "agent" && verdict.by.peer === reader,
	)
		? verdicts
		: "hidden";
}

export interface VerdictOptions {
	by?: string;
	agreed?: string;
}

export function filedVerdict(
	context: ExperimentVerbContext,
	typedVariant: string | undefined,
	typedKind: string | undefined,
	what: string | undefined,
	options: VerdictOptions,
): VerbAnswer {
	const usage = "gbench verdict --help";
	const variant = typedVariant?.replace(/^v:/, "");
	const kind = KINDS.find((each) => each === typedKind);
	if (!variant || !kind || !what?.trim())
		return refused(
			context,
			"verdict",
			"verdict needs v:<variant>, keep, drop or next, and what holds",
			[usage],
		);
	// exp-reading-2#1250: a peer files on the variant's own experiment, ended or not; the agent only on the open one
	const experiment =
		options.by === undefined
			? context.records.experiments.current()
			: experimentOfVariant(context, variant);
	const rounds = experiment ? roundsOf(context, experiment.id) : [];
	if (!experiment || !rounds.some((round) => round.variant === variant))
		return refused(
			context,
			"verdict",
			`v:${variant} is not a round of an open experiment`,
			["gbench show '@exp'"],
		);
	const peers = experiment.mandate.peers.map((peer) => peer.name);
	if (options.by !== undefined && !peers.includes(options.by))
		return refused(
			context,
			"verdict",
			`${options.by} is not a peer of the mandate: ${peers.length ? peers.join(", ") : "it names none"}`,
			["gbench show '@exp'"],
		);
	const waits =
		options.by === undefined && kind === "keep" && options.agreed === undefined;
	const round = rounds.length;
	// D16: the yes given to a keep that waits holds that keep, never a second one beside it
	const waitingKeep =
		options.by === undefined && kind === "keep" && options.agreed !== undefined
			? context.records.verdicts
					.ofVariant(variant)
					.findLast(
						(each) =>
							each.by === "agent" &&
							each.kind === "keep" &&
							each.state === "waiting",
					)
			: undefined;
	if (waitingKeep)
		context.records.verdicts.update(waitingKeep.seq, {
			state: "held",
			agreedWords: options.agreed,
		});
	else
		context.records.verdicts.add({
			experiment: experiment.id,
			variant,
			kind,
			what: what.trim(),
			by: options.by === undefined ? "agent" : { peer: options.by },
			...(options.agreed === undefined ? {} : { agreedWords: options.agreed }),
			state: waits ? "waiting" : "held",
		});
	if (waits)
		// D16: a keep without the yes is a stop until the yes or an answer
		context.records.experimentEvents.add({
			experiment: experiment.id,
			kind: "stop",
			text: `keep v:${variant}`,
			by: "agent",
			round,
		});
	const onVariant = currentVerdicts(
		context.records.verdicts.ofVariant(variant),
	);
	const lines =
		options.by === undefined
			? [
					`v:${variant} ${kind}: ${what.trim()}  ${waits ? "recorded, waiting on the person: a keep holds only with their yes" : `held, decided by ${options.agreed === undefined ? "the agent" : "the agent and the person"}`}`,
				]
			: [
					`v:${variant} ${kind} by ${options.by}: ${what.trim()}  ${experiment.ended ? `filed late, exp:${experiment.id} ended` : "filed"}`,
					"the verdicts on it, now that you filed:",
					...verdictLines(context, onVariant),
				];
	const answer = experimentAnswer(
		context,
		experiment.id,
		[
			...lines,
			...(waits
				? [
						`hint: ask the person, then: gbench verdict v:${variant} keep '<what holds>' --agreed '<their words>'`,
					]
				: []),
		].join("\n"),
		waits
			? [WAIT_LINE]
			: [
					experiment.ended
						? `gbench show exp:${experiment.id}`
						: "gbench show '@exp'",
				],
		waits ? EXIT.waitingOnPerson : EXIT.done,
	);
	return { ...answer, kind: "verdict", acted: true };
}
