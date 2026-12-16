// `gbench decide v:<variant> continue|keep|drop '<reason>' [--on <what>] [--by <peer>] [--agreed '<their words>']` (D16, D18,
// D19, the compare spec §4; `gbench verdict` is its old name): what it rests on is another's judgment, never its author's;
// a keep holds only with the human's yes; peers file blind and see the others' once filed. Under `together` every verdict
// of the main agent is a proposal; the human's other decision is a row of its own beside it (ideas-and-judge#1265).
import {
	EXIT,
	type IdeaGroup,
	needsHumansYes,
	type VerbAnswer,
	type VerdictKind,
	waitingOf,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { refused } from "../lib/verb-answers";
import type { ExperimentRecord, VerdictRecord } from "../records";
import { ANSWER_HINT, decideHint, WAIT_LINE } from "./consts";
import { afterKeep } from "./experiment-confirmation";
import { drawsOf } from "./experiment-draws";
import {
	basisOf,
	basisWords,
	besideKeep,
	evidenceFor,
	luckWords,
	restedOn,
	saidKind,
	versionsCompared,
} from "./experiment-judged";
import { experimentOfVariant, lateMark } from "./experiment-late";
import { type ExperimentContext, heldIdeasOf } from "./experiment-rounds";
import {
	type ExperimentVerbContext,
	experimentAnswer,
} from "./experiment-verbs";
import {
	noVersionWords,
	versionOfVariant,
	versionTyped,
} from "./experiment-versions";

const KINDS: readonly VerdictKind[] = ["keep", "drop", "next", "ask"];
/** Go on is `next` in the records and in the old verb, typed `continue`; `go-on`, its old word, still taken. */
const typedKind = (kind: VerdictKind): string =>
	kind === "next" ? "continue" : kind;

const verdictBy = (verdict: Pick<VerdictRecord, "by">): string =>
	verdict.by === "agent" ? "the agent" : verdict.by.peer;

/** A list of one variant's verdicts names each one's experiment when they span several (two questions, one variant), and the
 * case a verdict was filed on when it is another of its idea. */
export const verdictLines = (
	context: ExperimentContext,
	verdicts: VerdictRecord[],
	about?: string,
): string[] => {
	const several = new Set(verdicts.map((each) => each.experiment)).size > 1;
	return verdicts.map(
		(each) =>
			`${verdictLine(context, each)}${about && each.variant !== about ? `  on v:${each.variant}` : ""}${several ? `  exp:${each.experiment}` : ""}${lateMark(context, each)}`,
	);
};

/** What a verdict filed without the human's words is now: waiting, left to confirm, or only what was proposed. */
export function waitingWords(
	context: ExperimentContext,
	verdict: VerdictRecord,
): string {
	if (verdict.state !== "waiting") return "";
	const experiment = context.records.experiments.get(verdict.experiment);
	const held = experiment && heldIdeasOf(context, experiment);
	const group = held?.ofVariant.get(verdict.variant);
	// settled by a later verdict, an answer or the end: no one is waited on
	const current = group?.verdict as VerdictRecord | undefined;
	if (!held || !group || current?.seq !== verdict.seq)
		return verdict.kind === "ask" ? "  answered" : "  proposed";
	const waits = waitingOf(group, held.facts);
	if (waits?.stops) return "  waiting for the human";
	return verdict.kind === "keep" && !held.facts.ended
		? "  to confirm"
		: "  proposed";
}

export function verdictLine(
	context: ExperimentContext,
	verdict: VerdictRecord,
): string {
	const who =
		verdict.by === "agent" && verdict.agreedWords
			? "the agent and the human"
			: verdictBy(verdict);
	const then = verdict.nextMove ? `  then: ${verdict.nextMove}` : "";
	const experiment = context.records.experiments.get(verdict.experiment);
	const rests =
		experiment && verdict.by === "agent" && verdict.kind !== "ask"
			? `  (${basisWords(basisOf(context, experiment, verdict))})`
			: "";
	return `  ${saidKind(verdict.kind)}: ${verdict.what}${then}${rests}  by ${who}${waitingWords(context, verdict)}${verdict.agreedWords ? `  the human: "${verdict.agreedWords}"` : ""}`;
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

/** The verdicts on every case of a variant's idea, in its own experiment: what a peer stays blind to until it filed on one. */
export function verdictsOnIdea(
	context: ExperimentContext,
	variant: string,
): VerdictRecord[] {
	const experiment = experimentOfVariant(context, variant);
	if (!experiment) return [];
	const { ofVariant } = heldIdeasOf(context, experiment);
	const group = ofVariant.get(variant);
	return context.records.verdicts
		.of(experiment.id)
		.filter((verdict) => group && ofVariant.get(verdict.variant) === group);
}

/** Whether the idea a variant is a case of was dropped; a baseline is the recorded call, never a dropped idea. */
export function isDropped(
	context: ExperimentContext,
	variant: string,
): boolean {
	const experiment = experimentOfVariant(context, variant);
	const group =
		experiment && heldIdeasOf(context, experiment).ofVariant.get(variant);
	return (
		group?.baseline === false &&
		group.verdict?.kind === "drop" &&
		group.verdict.state === "held"
	);
}

/** Every verdict that covers a variant: those on its idea, and its own under another experiment. */
export function verdictsCovering(
	context: ExperimentContext,
	variant: string,
): VerdictRecord[] {
	const onIdea = verdictsOnIdea(context, variant);
	const seqs = new Set(onIdea.map((each) => each.seq));
	return [
		...context.records.verdicts
			.ofVariant(variant)
			.filter((each) => !seqs.has(each.seq)),
		...onIdea,
	];
}

/** D18: read `--by <peer>`, every verdict is hidden until that peer filed on the idea (`onIdea`); without, all shown. */
export function visibleVerdicts(
	verdicts: VerdictRecord[],
	reader: string | undefined,
	onIdea: VerdictRecord[] = verdicts,
): VerdictRecord[] | "hidden" {
	if (reader === undefined) return verdicts;
	return onIdea.some(
		(verdict) => verdict.by !== "agent" && verdict.by.peer === reader,
	)
		? verdicts
		: "hidden";
}

/** The variants whose verdicts a reader `--by` a peer may not see yet (D18): every case of an idea it has not filed on. */
export function hiddenVariantsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	reader: string | undefined,
): Set<string> {
	if (reader === undefined) return new Set();
	const variants = heldIdeasOf(context, experiment).groups.flatMap((group) =>
		group.rounds.map((round) => round.variant),
	);
	return new Set(
		[...new Set(variants)].filter(
			(variant) =>
				visibleVerdicts(verdictsOnIdea(context, variant), reader) === "hidden",
		),
	);
}

interface VerdictOptions {
	by?: string;
	agreed?: string;
	nextMove?: string;
	/** What it rests on, as typed: `comparison`, `peer`, `check:<name>`, `human`. */
	on?: string;
}

export function filedVerdict(
	context: ExperimentVerbContext,
	typedVariant: string | undefined,
	typed: string | undefined,
	typedWhat: string | undefined,
	options: VerdictOptions,
): VerbAnswer {
	const refusedWith = (why: string, next: string) =>
		refused(context, "verdict", why, [next]);
	const usage = "gbench decide --help";
	// `v12` is the open experiment's version of that number: the newest of its requests stands for it
	const open = context.records.experiments.current();
	const variant =
		typedVariant && /^v\d+$/.test(typedVariant) && open
			? versionTyped(context, open, typedVariant)?.newest.name
			: typedVariant?.replace(/^v:/, "");
	if (typedVariant && /^v\d+$/.test(typedVariant) && open && !variant)
		return refusedWith(
			noVersionWords(context, open, typedVariant),
			"gbench show '@exp'",
		);
	const kind = KINDS.find((each) =>
		[each, typedKind(each), saidKind(each)].includes(
			typed === "go-on" ? "continue" : (typed ?? ""),
		),
	);
	// exp-reading-2#1250: a peer files on the variant's own experiment, ended or not; the agent only on the open one
	const experiment =
		options.by === undefined || !variant
			? context.records.experiments.current()
			: experimentOfVariant(context, variant);
	const past = variant ? experimentOfVariant(context, variant) : undefined;
	if (!experiment && past)
		return refusedWith(
			`exp:${past.id} ended: its decisions stay as they are, a keep is confirmed before --end`,
			gbenchLine("show", `exp:${past.id}`),
		);
	const held = experiment && heldIdeasOf(context, experiment);
	const idea = variant ? held?.ofVariant.get(variant) : undefined;
	const proposal =
		options.by === undefined && idea?.verdict?.state === "waiting"
			? (idea.verdict as VerdictRecord)
			: undefined;
	// the human's decision on a proposal keeps its finding when none is typed
	const what =
		typedWhat?.trim() || (options.agreed === undefined ? "" : proposal?.what);
	if (!variant || !kind || !what)
		return refusedWith(
			"decide needs a version, v12 or v:<variant>, continue, keep or drop, and the reason",
			usage,
		);
	if (
		kind === "ask" &&
		(options.by !== undefined || options.agreed !== undefined)
	)
		return refusedWith(
			"ask is the main agent's question to the human: no --by, no --agreed",
			usage,
		);
	if (!experiment || !idea)
		return refusedWith(
			`v:${variant} is not a round of an open experiment`,
			"gbench show '@exp'",
		);
	const peers = experiment.mandate.peers.map((peer) => peer.name);
	if (options.by !== undefined && !peers.includes(options.by))
		return refusedWith(
			`${options.by} is not a peer of the mandate: ${peers.length ? peers.join(", ") : "it names none"}`,
			"gbench show '@exp'",
		);
	const waits =
		options.by === undefined &&
		options.agreed === undefined &&
		needsHumansYes(kind, experiment.mandate.involve);
	// D16: the human's yes holds the proposal itself; another decision is a row beside it, so both are kept
	const isYes = options.agreed !== undefined && proposal?.kind === kind;
	const isDecision = options.by === undefined && kind !== "ask" && !isYes;
	const evidence = isDecision
		? evidenceFor(context, experiment, {
				variant,
				kind,
				...(options.on ? { on: options.on } : {}),
				isHumans: options.agreed !== undefined,
			})
		: undefined;
	if (evidence && "refused" in evidence)
		return refused(context, "verdict", evidence.refused, evidence.next);
	if (isYes)
		context.records.verdicts.update((proposal as VerdictRecord).seq, {
			state: "held",
			agreedWords: options.agreed,
			// a reason typed with their yes is the reason now
			...(typedWhat?.trim() ? { what } : {}),
		});
	else
		context.records.verdicts.add({
			experiment: experiment.id,
			variant,
			kind,
			what,
			...(options.nextMove ? { nextMove: options.nextMove } : {}),
			...(options.agreed !== undefined && proposal && proposal.kind !== "ask"
				? { proposed: proposal.kind }
				: {}),
			by: options.by === undefined ? "agent" : { peer: options.by },
			...(options.agreed === undefined ? {} : { agreedWords: options.agreed }),
			state: waits ? "waiting" : "held",
			...(evidence
				? restedOn(context, experiment, variant, evidence.judgment)
				: {}),
		});
	return {
		...filedAnswer(
			context,
			experiment,
			idea,
			{ variant, kind, what, waits },
			options,
		),
		kind: "verdict",
		acted: true,
	};
}

function filedAnswer(
	context: ExperimentVerbContext,
	experiment: ExperimentRecord,
	idea: IdeaGroup,
	filed: { variant: string; kind: VerdictKind; what: string; waits: boolean },
	options: VerdictOptions,
): VerbAnswer {
	const { variant, kind, what, waits } = filed;
	const stops =
		waits && !(kind === "keep" && experiment.mandate.involve.mode === "at-end");
	const cases = new Set(idea.rounds.map((round) => round.variant)).size;
	const filedNow = context.records.verdicts.ofVariant(variant).at(-1);
	const version = versionOfVariant(context, experiment, variant);
	const basis = filedNow && basisOf(context, experiment, filedNow);
	const beside =
		basis &&
		version &&
		kind === "keep" &&
		besideKeep(context, experiment, version, basis);
	const rests =
		basis && options.by === undefined && kind !== "ask"
			? `  rests on ${[basis, ...(beside ? [beside] : [])].map(basisWords).join("; beside it, ")}`
			: "";
	const covers = cases > 1 ? `  (its ${cases} cases)` : "";
	const said = !waits
		? `held, decided by ${options.agreed === undefined ? "the agent" : "the agent and the human"}`
		: kind === "ask"
			? "asked, waiting for the human: no send goes until they answer"
			: !stops
				? "keep? human decides: kept once they say yes; the sends go on"
				: kind === "keep"
					? "recorded, waiting for the human: a keep holds only with their yes"
					: "proposed, waiting for the human's decision";
	const lines =
		options.by === undefined
			? [
					`${version?.label ?? `v:${variant}`} ${saidKind(kind)}: ${what}  ${said}${covers}${rests}`,
				]
			: [
					`${version?.label ?? `v:${variant}`} ${saidKind(kind)} by ${options.by}: ${what}  ${experiment.ended ? `filed late, exp:${experiment.id} ended` : "filed"}`,
					"the decisions on it, now that you filed:",
					...verdictLines(
						context,
						currentVerdicts(verdictsOnIdea(context, variant)),
					),
				];
	const hint =
		kind === "ask"
			? ANSWER_HINT
			: decideHint(version?.address ?? `v:${variant}`);
	const kept =
		kind === "keep" && options.by === undefined && version
			? afterKeep(context, experiment, version)
			: undefined;
	return experimentAnswer(
		context,
		experiment.id,
		[
			...lines,
			...(kind === "keep" && waits
				? luckWords(versionsCompared(context, experiment))
				: []),
			...(waits ? [hint] : []),
			...(kept?.text ?? []),
		].join("\n"),
		stops
			? [WAIT_LINE]
			: [
					...(kept?.next ?? []),
					...(kind === "next" && options.by === undefined && version
						? drawsOf(context, [version]).map(({ line }) => `${line} --missing`)
						: []),
					experiment.ended
						? `gbench show exp:${experiment.id}`
						: "gbench show '@exp'",
				],
		stops ? EXIT.waitingOnHuman : EXIT.done,
	);
}
