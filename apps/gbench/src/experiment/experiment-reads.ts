// What an experiment reads back (D18, D22, D34): `show '@exp'` and `show exp:<n>`, `show v:<variant> --brief`, and
// the read API's list and detail, every verdict's blindness applied by the reader's `--by`.

import type {
	ExperimentCallRounds,
	ExperimentDetail,
	ExperimentList,
	ExperimentRound,
	ExperimentSummary,
	ExperimentVerdict,
	HumanWords,
	RoundDotKind,
	VerbAnswer,
} from "@graph-bench/contracts";
import {
	EXIT,
	ideaKeyOf,
	ideasOf,
	originalsOf,
	waitingOf,
} from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerText } from "../lib/reply-paths";
import { refused } from "../lib/verb-answers";
import {
	type ExperimentRecord,
	type GradeRecord,
	roundGradeLine,
	type VerdictRecord,
} from "../records";
import { isKeepInDoubt } from "./experiment-confirmation";
import { ideaLines } from "./experiment-ideas";
import { saidKind } from "./experiment-judged";
import { experimentOfVariant, lateMark } from "./experiment-late";
import { mandateLines } from "./experiment-mandate";
import {
	briefPeersLine,
	peersFiledOf,
	peersFiledText,
	splitOf,
} from "./experiment-peers";
import {
	missingOf,
	selfCheckDue,
	setupNext,
	setupOf,
	setupShown,
} from "./experiment-setup";
import {
	caseCountsOf,
	ORIGINAL,
	versionOfVariant,
	versionsOf,
} from "./experiment-versions";

const childLines = (children: string[]): string[] =>
	children.length
		? [`child: ${children.map((name) => `v:${name}`).join(", ")}`]
		: [];

import { repliesBeside } from "./experiment-replies";
import {
	type ExperimentContext,
	type HeldRound,
	heldIdeasOf,
	roundsOf,
} from "./experiment-rounds";
import { rubricProposed } from "./experiment-rubric";
import { runSpendOf, spendLine } from "./experiment-run-spend";
import {
	estimatedWords,
	experimentAddress,
	namedReasons,
	shownStateOf,
	stateWords,
} from "./experiment-state";
import {
	type ExperimentVerbContext,
	experimentAnswer,
	humanWordsLines,
	questionOf,
} from "./experiment-verbs";
import {
	currentVerdicts,
	hiddenVariantsOf,
	verdictLine,
	verdictLines,
	verdictsCovering,
	verdictsOnIdea,
	visibleVerdicts,
	waitingWords,
} from "./experiment-verdicts";
import { humanWaitsOf } from "./experiment-waits";
import {
	gradesByVariantOf,
	roundFiguresOf,
	roundGradesOf,
} from "./round-grades";

/** `@exp` (the open one) or `exp:<n>`. */
function addressed(
	context: ExperimentContext,
	ref: string,
): ExperimentRecord | undefined {
	if (ref === "@exp") return context.records.experiments.current();
	if (ref === "@draft") return context.records.experiments.draft();
	const n = /^exp:(\d+)$/.exec(ref)?.[1];
	return n === undefined
		? undefined
		: context.records.experiments.get(Number(n));
}

/** The latest held verdict of the agent on a variant: its round's decision (D16). */
function decisionOf(verdicts: VerdictRecord[]): VerdictRecord | undefined {
	return verdicts.findLast(
		(verdict) => verdict.by === "agent" && verdict.state === "held",
	);
}

function verdictsLine(
	context: ExperimentContext,
	verdicts: VerdictRecord[],
	hidden: boolean,
): string {
	if (hidden) return "hidden until you file yours";
	const decision = decisionOf(verdicts);
	const proposal = verdicts.findLast((verdict) => verdict.state === "waiting");
	const words = proposal && waitingWords(context, proposal).trim();
	const proposed = proposal
		? `${saidKind(proposal.kind)} ${words}`
		: "unjudged";
	if (!decision) return proposed;
	return words && words !== "proposed"
		? `${saidKind(decision.kind)} (${proposed})`
		: saidKind(decision.kind);
}

/** What every judge is told beside the criteria, whole: in force, and proposed. */
const judgeTexts = ({ rubrics, rubricProposed }: ExperimentRecord) =>
	[rubrics.at(-1)?.judge, rubricProposed?.judge].flatMap((each) =>
		each ? [`${each.name}:`, each.text] : [],
	);

/** `gbench show '@exp'`, `gbench show exp:<n>` (D22). */
export function shownExperiment(
	context: ExperimentVerbContext,
	ref: string,
	reader: string | undefined,
	options: {
		/** What `compare/` says, as the page: counts, baseline, comparisons and versions, the rubrics. A peer reads none. */
		overview?: { counts: string[]; lists: string[]; rubrics: string[] };
		/** `--all`: every mark too, though versions say how each was judged. */
		isWhole?: boolean;
		/** `--rounds`: every round and the decisions on them. */
		rounds?: boolean;
		/** `--rubrics`: the rubrics' history. */
		rubrics?: boolean;
		/** `--md`: a draft as plain markdown. */
		isMarkdown?: boolean;
	} = {},
): VerbAnswer {
	const { overview, isWhole = false } = options;
	const experiment = addressed(context, ref);
	if (!experiment)
		return refused(
			context,
			"show",
			ref === "@exp"
				? "no open experiment"
				: ref === "@draft"
					? "no draft experiment"
					: `no experiment ${ref}`,
			[
				ref === "@draft"
					? "gbench experiment '<question>' --cases tag:<tag> --held tag:<tag> --why '<why>'"
					: "gbench experiment --list",
			],
		);
	if (experiment.state === "draft")
		return setupShown(context, experiment, options.isMarkdown === true);
	const verdicts = currentVerdicts(context.records.verdicts.of(experiment.id));
	const hidden = hiddenVariantsOf(context, experiment, reader);
	const held = shownStateOf(context, experiment);
	// D18 (v1-F1): a keep waiting on a hidden variant is not named to the reader
	const shown = namedReasons(context, experiment, {
		...held,
		reasons: held.reasons.map((reason) =>
			[...hidden].some(
				(variant) =>
					reason.includes(`v:${variant} `) || reason.includes(`v:${variant}?`),
			)
				? "a decision waits for the human"
				: reason,
		),
	});
	const rounds = roundsOf(context, experiment.id);
	// a round and a decision are named by their version's number first, as the page names them
	const versionAddressOf = (variant: string) => {
		const address = versionOfVariant(context, experiment, variant)?.address;
		return address ? `${address} ` : "";
	};
	const peerNames = experiment.mandate.peers.map((peer) => peer.name);
	// a peer reads an idea once, on any of its cases; a baseline asks for none
	const missing = heldIdeasOf(context, experiment).groups.flatMap((group) => {
		const variant = group.rounds.at(-1)?.variant ?? "";
		return group.baseline || reader !== undefined
			? []
			: peersFiledOf(peerNames, verdictsOnIdea(context, variant)).flatMap(
					(peer) =>
						peer.filed
							? []
							: [
									gbenchLine(
										"show",
										`v:${variant}`,
										"--brief",
										"--by",
										peer.name,
									),
								],
				);
	});
	const grades = gradesByVariantOf(context, experiment);
	const isCompared = context.records.comparisons.of(experiment.id).length > 0;
	const hasMarks = isWhole || reader !== undefined || !isCompared;
	const first = versionsOf(context, experiment).get(ORIGINAL);
	const names = new Set(first?.variants.map(({ name }) => name));
	const early = hasMarks
		? 0
		: [...names].reduce(
				(sum, name) => sum + context.records.tries.answeredOf(name).count,
				0,
			) -
			rounds.reduce(
				(sum, round) =>
					sum +
					(names.has(round.variant) && round.kind === "try"
						? round.tries - round.failed
						: 0),
				0,
			);
	const roundLines = rounds.flatMap((round) => {
		const onVariant = verdicts.filter((each) => each.variant === round.variant);
		const blind = hidden.has(round.variant);
		// exp-reading#1249: the peers filed or not; a peer reading sees only its own
		const onIdea = verdictsOnIdea(context, round.variant);
		const filed = peersFiledOf(peerNames, onIdea).filter(
			(peer) =>
				(reader === undefined || peer.name === reader) &&
				(peer.filed || !round.baseline),
		);
		return [
			`  ${versionAddressOf(round.variant)}v:${round.variant}  round ${round.round}  ${round.kind === "ask" ? "ask" : `${round.tries} sent${round.failed ? `, ${round.failed} failed` : ""}`}  ${round.priced ? moneyText(round.cost) : "cost —"}  ${verdictsLine(context, onVariant, blind)}`,
			...(filed.length
				? [
						`    peers: ${peersFiledText(filed)}${!blind && splitOf(onVariant) ? " · split" : ""}`,
					]
				: []),
			// exp-reading-3#1253: the round's try grades; a --by reader sees none
			...(reader === undefined && hasMarks
				? roundGradesOf(experiment, round, grades).map(
						(count) => `    ${roundGradeLine(count)}`,
					)
				: []),
		];
	});
	const shownVerdicts = [
		...new Set(verdicts.map((each) => each.variant)),
	].flatMap((variant) => {
		return hidden.has(variant)
			? [`  v:${variant}: hidden until you file yours`]
			: verdicts
					.filter((each) => each.variant === variant)
					.map(
						(verdict) =>
							`  ${versionAddressOf(variant)}v:${variant}${verdictLine(context, verdict)}${lateMark(context, verdict)}`,
					);
	});
	const proposal = rubricProposed(experiment);
	// a peer reads what it judges, not what the human is asked
	const waits = reader === undefined ? humanWaitsOf(context, experiment) : [];
	const words = humanWordsLines(context, experiment, hidden);
	const self = experimentAddress(experiment.id);
	const typedSelf = ref === "@exp" ? "'@exp'" : ref;
	// as the page: the rounds and the rubrics behind their flags, the peers' briefs said once
	const isPaged = overview !== undefined;
	const roundsShown = !isPaged || options.rounds === true;
	const peers = [...new Set(missing.map((line) => line.split(" --by ")[1]))];
	const rubricsHeld =
		overview?.rubrics.filter((line) => line.startsWith("rubric ")).length ?? 0;
	// D22 (v1-F2): --json carries the experiment, as blind as the text
	const detail = blindDetail(detailOf(context, experiment), hidden, reader);
	const ideas = ideasOf(detail);
	const originals = originalsOf(detail);
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`${self}  ${waits.length && shown.state !== "paused" ? "waiting for the human" : stateWords(shown)}${isPaged ? `  ${experiment.question}` : ""}`,
				...(overview?.counts.slice(0, 1) ?? []),
				`${spendLine(shown.spent, detail.runSpend, experiment.mandate.budget)}${estimatedWords(context, experiment)}`,
				...(overview?.counts.slice(1) ?? []),
				// as the page says it; only `wait` exits 7 on it, a read is done
				...(waits.length ? [`human needed: ${waits.join("; ")}`] : []),
				...(overview?.lists ?? []),
				...(isPaged && missing.length
					? [
							`peers to brief: ${peers.join(", ")}, ${plural(missing.length, "brief")} in all; the first: ${missing[0]}`,
						]
					: []),
				...mandateLines(experiment.mandate, experiment.rubrics.at(-1)),
				...(isWhole ? judgeTexts(experiment) : []),
				// as the page, the versions' lines say what each is; their marks and cases are --all's
				...(isPaged && !isWhole
					? []
					: ideaLines(detail, ideas, originals, hasMarks, isWhole)),
				...(hasMarks
					? []
					: [
							`checks of each case: gbench show ${ref === "@exp" ? "'@exp'" : ref} --all`,
							...(early > 0
								? [
										`${plural(early, "sample")} of the original came before the mandate: in the comparisons, not in these marks`,
									]
								: []),
						]),
				...(isPaged
					? options.rubrics
						? overview.rubrics
						: rubricsHeld
							? [
									`rubrics: ${rubricsHeld}, rubric ${rubricsHeld} in force${proposal ? ", one proposed" : ""}: gbench show ${typedSelf} --rubrics`,
								]
							: []
					: []),
				...(roundsShown
					? [
							`rounds:${rounds.length ? "" : " none yet"}`,
							...roundLines,
							`decisions:${shownVerdicts.length ? "" : " none yet"}`,
							...shownVerdicts,
						]
					: [
							`rounds: ${rounds.length}, decisions on them: ${shownVerdicts.length}: gbench show ${typedSelf} --rounds`,
						]),
				`the human's words:${words.length ? "" : " none yet"}`,
				...words,
			].join("\n"),
			[
				// before any version: the baseline drawn, then the self-check
				...(selfCheckDue(context, experiment)
					? [setupNext(context, experiment)]
					: []),
				...(proposal
					? [gbenchLine("experiment", "--agreed", "<their words>")]
					: []),
				...(isPaged ? missing.slice(0, 1) : missing),
				...(rounds.length
					? [gbenchLine("show", `v:${rounds.at(-1)?.variant}`, "--brief")]
					: ["gbench resend --help"]),
			],
			EXIT.done,
			{ ...detail, ideas, originals },
		),
		kind: "show",
	};
}

/** The detail with every verdict on a hidden variant, and all that reveals one, left out (D18, D26). */
function blindDetail(
	full: ExperimentDetail,
	hidden: Set<string>,
	reader?: string,
): ExperimentDetail {
	// exp-reading#1249: a peer reading sees only its own entry of peersFiled
	const detail =
		reader === undefined
			? full
			: {
					...full,
					reader,
					calls: full.calls.map((call) => ({
						...call,
						rounds: call.rounds.map(
							({ grades: _grades, notPassed: _not, ...round }) =>
								round.peersFiled
									? {
											...round,
											peersFiled: round.peersFiled.filter(
												(peer) => peer.name === reader,
											),
										}
									: round,
						),
					})),
				};
	if (hidden.size === 0) return detail;
	return {
		...detail,
		keptCount: new Set(
			detail.verdicts
				.filter(
					(each) =>
						!hidden.has(each.variant) &&
						each.by === "agent" &&
						each.kind === "keep" &&
						each.state === "held",
				)
				.map((each) => each.variant),
		).size,
		calls: detail.calls.map((call) => ({
			...call,
			rounds: call.rounds.map((round) => {
				if (!hidden.has(round.variant)) return round;
				const { decision: _decision, ...rest } = round;
				return {
					...rest,
					dot: round.dot === "baseline" ? "baseline" : "open",
					peers: [],
					disagreement: false,
				};
			}),
		})),
		verdicts: detail.verdicts.filter((each) => !hidden.has(each.variant)),
		events: detail.events.filter(
			(event) =>
				!(
					event.kind === "stop" &&
					[...hidden].some((variant) => event.text?.includes(`v:${variant}`))
				),
		),
		humanWords: detail.humanWords
			.filter(
				(words) =>
					!(
						words.on === "verdict" &&
						words.variant &&
						hidden.has(words.variant)
					),
			)
			// an ask on a hidden variant is a verdict: its question stays out of the answer given to it
			.map(({ asked, ...words }) =>
				detail.verdicts.some(
					(each) => each.what === asked && hidden.has(each.variant),
				) || asked === undefined
					? words
					: { ...words, asked },
			),
	};
}

/** `gbench show v:<variant> --brief [--by <peer>]` (D18): what changed and why, its replies beside its parent's. */
export function briefOf(
	context: ExperimentVerbContext,
	typedVariant: string,
	reader: string | undefined,
	diff: string[] = [],
): VerbAnswer {
	const name = typedVariant.replace(/^v:/, "");
	const variant = context.records.variants.get(name);
	if (!variant)
		return refused(context, "show", `no variant v:${name}`, [
			"gbench show '@exp'",
		]);
	const experiment = experimentOfVariant(context, name);
	const children = context.records.variants.childrenOf(name);
	const paths = experiment?.mandate.read ?? ["response.content[0].text"];
	const verdicts = currentVerdicts(verdictsCovering(context, name));
	const visible = visibleVerdicts(
		verdicts,
		reader,
		verdictsOnIdea(context, name),
	);
	const lines = [
		`v:${name}${variant.parent ? ` from v:${variant.parent}` : " (original context)"}  lab:${variant.lab}${experiment ? `  ${experimentAddress(experiment.id)}` : ""}`,
		...(experiment?.rubrics.length
			? [`good: ${experiment.rubrics.at(-1)?.good}`]
			: []),
		`what changed:${variant.changes.length ? "" : " nothing (the original context)"}`,
		...variant.changes.map((change) => `  ${change.file}  ${change.change}`),
		// fixes#D9 (v1-X9): the change itself, capped, read by lab/ and handed in
		...diff.map((line) => `    ${line}`),
		`why:${variant.why ?? "not given"}`,
		...repliesBeside(context, experiment, name, variant.parent, paths),
		...childLines(children),
		visible === "hidden"
			? "decisions: hidden until you file yours"
			: `decisions:${visible.length ? "" : " none yet"}`,
		...(visible === "hidden" ? [] : verdictLines(context, visible, name)),
		...briefPeersLine(experiment, verdicts, reader),
	];
	return {
		...experimentAnswer(context, experiment?.id, lines.join("\n"), [
			...(variant.changes.length
				? [gbenchLine("show", `lab:${variant.lab}`, "--diff")]
				: []),
			...(children.length === 1
				? [gbenchLine("show", `v:${children[0]}`, "--brief")]
				: []),
			"gbench show '@exp'",
		]),
		kind: "show",
	};
}

/** `show v:<variant>`'s verdicts section (D16, D18), blind `--by` a peer that has not filed. */
export function verdictSectionOf(
	context: ExperimentContext,
	variant: string,
	reader: string | undefined,
): string[] {
	const verdicts = currentVerdicts(verdictsCovering(context, variant));
	const visible = visibleVerdicts(
		verdicts,
		reader,
		verdictsOnIdea(context, variant),
	);
	if (visible === "hidden") return ["decisions: hidden until you file yours"];
	return [
		`decisions:${visible.length ? "" : " none yet"}`,
		...verdictLines(context, visible, variant),
	];
}

// ---------- the read API (D34) ----------

const verdictOfRecord = (verdict: VerdictRecord): ExperimentVerdict => ({
	variant: verdict.variant,
	kind: verdict.kind,
	what: verdict.what,
	...(verdict.nextMove ? { nextMove: verdict.nextMove } : {}),
	...(verdict.proposed ? { proposed: verdict.proposed } : {}),
	by: verdict.by,
	...(verdict.agreedWords ? { agreedWords: verdict.agreedWords } : {}),
	state: verdict.state,
	at: verdict.at,
});

function summaryOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ExperimentSummary {
	const rounds = roundsOf(context, experiment.id);
	const kept = new Set(
		context.records.verdicts
			.of(experiment.id)
			.filter(
				(verdict) =>
					verdict.by === "agent" &&
					verdict.kind === "keep" &&
					verdict.state === "held",
			)
			.map((verdict) => verdict.variant),
	);
	const shown = shownStateOf(context, experiment);
	const ideas = heldIdeasOf(context, experiment);
	const waits = ideas.groups.flatMap(
		(group) => waitingOf(group, ideas.facts)?.verdict.kind ?? [],
	);
	// a question on the experiment, not yet answered
	const isAsked =
		!experiment.ended &&
		context.records.experimentEvents.of(experiment.id).at(-1)?.kind === "asked";
	const now = context.records.comparisons.calibratingNow();
	const isJudging =
		now.length > 0 &&
		context.records.comparisons
			.of(experiment.id)
			.some((each) => now.includes(each.id));
	const spentHere = context.records.experiments.spendOf(experiment.id);
	return {
		id: experimentAddress(experiment.id),
		question: experiment.question,
		state: shown.state,
		spent: shown.spent,
		...(spentHere === shown.spent ? {} : { spentHere }),
		budget: experiment.mandate.budget,
		opened: experiment.opened,
		...(experiment.agreedAt ? { agreedAt: experiment.agreedAt } : {}),
		...(experiment.ended ? { ended: experiment.ended } : {}),
		roundCount: rounds.length,
		keptCount: kept.size,
		...(experiment.state === "draft"
			? missingOf(experiment).length
				? {}
				: { waitsForHuman: "yes" as const }
			: waits.length ||
					isAsked ||
					isJudging ||
					isKeepInDoubt(context, experiment) ||
					rubricProposed(experiment)
				? {
						waitsForHuman:
							waits.includes("ask") || isAsked
								? "question"
								: isJudging
									? "judging"
									: "decision",
					}
				: {}),
		labs: [...new Set(rounds.map((round) => round.lab))],
	};
}

/** `GET /api/experiments`: newest first, open first; the labs outside any (D34, D35 (6)). */
export const experimentList = (context: ExperimentContext): ExperimentList =>
	context.records.kept("experiments", () => readList(context));

function readList(context: ExperimentContext): ExperimentList {
	const experiments = context.records.experiments
		.list()
		.map((experiment) => summaryOf(context, experiment))
		.sort(
			(left, right) =>
				Number(left.state === "ended") - Number(right.state === "ended"),
		);
	const underOne = new Set(
		context.records.experiments
			.list()
			.flatMap((experiment) =>
				roundsOf(context, experiment.id).map((round) => round.lab),
			),
	);
	return {
		experiments,
		labsOutside: context.records.labs
			.list()
			.map((lab) => lab.name)
			.filter((lab) => !underOne.has(lab)),
	};
}

function dotOf(
	decision: VerdictRecord | undefined,
	baseline: boolean,
): RoundDotKind {
	if (decision?.kind === "keep") return "kept";
	if (decision?.kind === "drop") return "dropped";
	return baseline && !decision ? "baseline" : "open";
}

function roundOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	round: HeldRound,
	verdicts: VerdictRecord[],
	peerNames: string[],
	grades: ReadonlyMap<string, GradeRecord[]>,
	isOriginal: boolean,
): ExperimentRound {
	const onVariant = verdicts.filter((each) => each.variant === round.variant);
	const decision = decisionOf(onVariant);
	const peers = onVariant.filter(
		(each) => each.by !== "agent" && each.state === "held",
	);
	const held = [...(decision ? [decision] : []), ...peers];
	const counts = roundGradesOf(experiment, round, grades);
	const match = context.records.variants.get(round.variant)?.match;
	return {
		lab: round.lab,
		variant: round.variant,
		...(round.why ? { why: round.why } : {}),
		...(round.edit ? { edit: round.edit } : {}),
		...(isOriginal ? { baseline: true } : {}),
		...(match ? { match } : {}),
		round: round.round,
		kind: round.kind,
		at: round.at,
		...(round.sending ? { sending: round.sending } : {}),
		tryCount: round.tries,
		cost: round.priced ? round.cost : null,
		dot: dotOf(decision, isOriginal),
		...(decision && decision.kind !== "ask"
			? {
					decision: {
						kind: decision.kind,
						what: decision.what,
						by: decision.agreedWords ? "agent and human" : "agent",
					},
				}
			: {}),
		peers: peers.map(verdictOfRecord),
		...(peerNames.length
			? { peersFiled: peersFiledOf(peerNames, onVariant) }
			: {}),
		disagreement: new Set(held.map((each) => each.kind)).size > 1,
		...(counts.length ? { grades: counts } : {}),
		...roundFiguresOf(round, grades.get(round.variant) ?? []),
	};
}

/** Each call's part of the answer, kept over writes: made again when one of its variants was touched. */
function callsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	verdicts: VerdictRecord[],
): ExperimentCallRounds[] {
	const rounds = roundsOf(context, experiment.id);
	const peerNames = experiment.mandate.peers.map((peer) => peer.name);
	const made = (of: readonly HeldRound[]) =>
		callsOfRounds(context, experiment, of, verdicts, peerNames);
	const calls = context.records.broughtForward<
		ReadonlyMap<string, ExperimentCallRounds>
	>(
		// what each part is read by, beside its own variants
		`calls ${experiment.id} ${experiment.agreedAt} ${experiment.ended} ${JSON.stringify(experiment.mandate)}`,
		() => made(rounds),
		(held, touched) => {
			const labs = new Set(
				rounds.flatMap((round) =>
					touched.has(round.variant) ? [round.lab] : [],
				),
			);
			return new Map([
				...held,
				...made(rounds.filter((round) => labs.has(round.lab))),
			]);
		},
	);
	// said anew at each read: a lab's case can change without a send
	const cases = new Map(
		[...versionsOf(context, experiment).values()].flatMap(({ caseOfLab }) => [
			...caseOfLab,
		]),
	);
	return [...calls.values()].map((call) => {
		const of = cases.get(call.lab);
		return of && of !== call.lab ? { ...call, case: of } : call;
	});
}

function callsOfRounds(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	rounds: readonly HeldRound[],
	verdicts: VerdictRecord[],
	peerNames: string[],
): Map<string, ExperimentCallRounds> {
	const byLab = new Map<string, ExperimentCallRounds>();
	// a lab's first request sent with words of its own is a version, not the original
	const originals = new Set(
		versionsOf(context, experiment)
			.get(ORIGINAL)
			?.variants.map(({ name }) => name),
	);
	const grades = gradesByVariantOf(context, experiment);
	for (const round of rounds) {
		let group = byLab.get(round.lab);
		if (!group) {
			const lab = context.records.labs.get(round.lab);
			const source = lab?.source;
			const [, run] = source?.from === "call" ? source.address.split("/") : [];
			group = {
				lab: round.lab,
				...(source?.from === "call"
					? {
							call: source.address,
							graphId: source.graphId,
							...(run ? { run } : {}),
							node: source.node,
							n: source.n,
						}
					: {}),
				rounds: [],
			};
			byLab.set(round.lab, group);
		}
		group.rounds.push(
			roundOf(
				context,
				experiment,
				round,
				verdicts,
				peerNames,
				grades,
				originals.has(round.variant),
			),
		);
	}
	return byLab;
}

function humanWordsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): HumanWords[] {
	const events = context.records.experimentEvents.of(experiment.id);
	const verdicts = context.records.verdicts.of(experiment.id);
	const rounds = roundsOf(context, experiment.id);
	return [
		...events.flatMap((event, index): HumanWords[] => {
			if (event.kind === "agreed" || event.kind === "rubric")
				return [{ on: "agreement", words: event.text ?? "", at: event.at }];
			if (event.kind !== "answered") return [];
			const asked = questionOf(events, index, verdicts);
			const followed = event.round ? rounds[event.round - 1] : undefined;
			return [
				{
					on: "answer",
					words: event.text ?? "",
					...(asked ? { asked } : {}),
					// the round it followed: its variant and that variant's round
					...(followed
						? { variant: followed.variant, round: followed.round }
						: {}),
					at: event.at,
				},
			];
		}),
		...verdicts.flatMap((verdict): HumanWords[] =>
			verdict.agreedWords
				? [
						{
							on: "verdict",
							words: verdict.agreedWords,
							variant: verdict.variant,
							at: verdict.at,
						},
					]
				: [],
		),
	];
}

/** `GET /api/experiments/:id` (D34): `exp:<n>` or `<n>`. */
export function experimentDetail(
	context: ExperimentContext,
	id: string,
): ExperimentDetail | undefined {
	const experiment = ofId(context, id);
	return experiment && detailOf(context, experiment);
}

const ofId = (context: ExperimentContext, id: string) =>
	addressed(context, id.startsWith("exp:") ? id : `exp:${id}`);

function detailOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ExperimentDetail {
	// what the human calibrates on now is in no answer of the page: a decision that stands on it would tell
	const judged = context.records.comparisons.calibratingNow();
	const verdicts = currentVerdicts(
		context.records.verdicts
			.of(experiment.id)
			.filter(({ comparison }) => !judged.includes(comparison ?? 0)),
	);
	const events = context.records.experimentEvents.of(experiment.id);
	const pauses = events.filter(
		(event) => event.kind === "paused" || event.kind === "continued",
	);
	return {
		...summaryOf(context, experiment),
		runSpend: runSpendOf(context, experiment.question),
		mandate: experiment.mandate,
		rubrics: experiment.rubrics,
		...(experiment.rubricProposed
			? { rubricProposed: experiment.rubricProposed }
			: {}),
		setup: setupOf(context, experiment, true),
		cases: caseCountsOf(context, experiment),
		pause: {
			paused: experiment.paused,
			...(pauses.at(-1) ? { at: pauses.at(-1)?.at } : {}),
		},
		calls: callsOf(context, experiment, verdicts),
		verdicts: verdicts.map(verdictOfRecord),
		events: events.map((event) => ({
			kind: event.kind,
			...(event.text === undefined ? {} : { text: event.text }),
			by: event.by,
			...(event.round === undefined ? {} : { round: event.round }),
			at: event.at,
		})),
		humanWords: humanWordsOf(context, experiment),
		reads: context.records.reads.ofExperiment(experiment.id),
		...stampOf(context, experiment, events.length),
	};
}

/** What `comparisons` would answer anew for: a version, a comparison, a pick, a decision, a reference. */
function stampOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	events: number,
): Pick<ExperimentDetail, "comparisonsAt"> {
	const { id } = experiment;
	const { comparisons, verdicts } = context.records;
	const held = comparisons.of(id);
	const filed = verdicts.of(id);
	const open = held
		.filter((each) => !each.ended)
		.flatMap((each) => comparisons.pairsOf(each.id));
	// new words are a new version; another case of one is not worth a read in the middle of a batch
	const versions = new Set(
		roundsOf(context, id).map((round) =>
			round.baseline ? round.why : ideaKeyOf(round),
		),
	).size;
	if (!versions) return {};
	const parts = [
		held.length,
		open.length,
		open.filter((pair) => pair.better).length,
		filed.length,
		...held.flatMap(({ setup: { calibration } }) =>
			calibration
				? [
						calibration.finishedAt
							? "f"
							: calibration.pairs.filter((pair) => pair.better).length,
					]
				: [],
		),
		filed.filter((each) => each.state === "held").length,
		events,
		versions,
		experiment.rubricProposed?.at ?? "",
	];
	return { comparisonsAt: parts.join(".") };
}

/** `GET /api/experiments/:id/found?words=`: the variants with a reply that holds the words, case apart. */
export function variantsFound(
	context: ExperimentContext,
	id: string,
	words: string,
): { variant: string; replies: number }[] | undefined {
	const experiment = ofId(context, id);
	const wanted = words.trim().toLowerCase();
	const holding =
		experiment &&
		context.records.tries
			.repliesOf(experiment.id)
			.filter((each) =>
				answerText(each.response).toLowerCase().includes(wanted),
			);
	return (
		holding &&
		[...Map.groupBy(holding, (each) => each.variant)].map(
			([variant, replies]) => ({ variant, replies: replies.length }),
		)
	);
}
