// What an experiment reads back (D18, D22, D34): `show '@exp'` and `show exp:<n>`, `show v:<variant> --brief`, and
// the read API's list and detail, every verdict's blindness applied by the reader's `--by`.
import type {
	ExperimentCallRounds,
	ExperimentDetail,
	ExperimentList,
	ExperimentRound,
	ExperimentSummary,
	ExperimentVerdict,
	PersonWords,
	RoundDotKind,
	VerbAnswer,
} from "@graph-bench/contracts";
import { EXIT } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { refused } from "../lib/verb-answers";
import {
	type ExperimentRecord,
	roundGradeLine,
	type VerdictRecord,
} from "../records";
import { experimentOfVariant, lateMark } from "./experiment-late";
import { mandateLines } from "./experiment-mandate";
import {
	briefPeersLine,
	peersFiledOf,
	peersFiledText,
	splitOf,
} from "./experiment-peers";

const childLines = (children: string[]): string[] =>
	children.length
		? [`child: ${children.map((name) => `v:${name}`).join(", ")}`]
		: [];

import { repliesBeside } from "./experiment-replies";
import {
	type ExperimentContext,
	type HeldRound,
	roundsOf,
} from "./experiment-rounds";
import { runSpendOf, spendLine } from "./experiment-run-spend";
import {
	experimentAddress,
	shownStateOf,
	stateWords,
} from "./experiment-state";
import {
	type ExperimentVerbContext,
	experimentAnswer,
	personWordsLines,
} from "./experiment-verbs";
import {
	currentVerdicts,
	verdictLine,
	verdictLines,
	visibleVerdicts,
} from "./experiment-verdicts";
import { roundGradesOf } from "./round-grades";

/** `@exp` (the open one) or `exp:<n>`. */
function addressed(
	context: ExperimentContext,
	ref: string,
): ExperimentRecord | undefined {
	if (ref === "@exp") return context.records.experiments.current();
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

function verdictsLine(verdicts: VerdictRecord[], hidden: boolean): string {
	if (hidden) return "hidden until you file yours";
	const decision = decisionOf(verdicts);
	const waiting = verdicts.some(
		(verdict) => verdict.state === "waiting" && verdict !== decision,
	);
	return decision
		? `${decision.kind}${waiting ? " (a keep waiting)" : ""}`
		: waiting
			? "keep waiting on the person"
			: "no verdict";
}

/** `gbench show '@exp'`, `gbench show exp:<n>` (D22). */
export function shownExperiment(
	context: ExperimentVerbContext,
	ref: string,
	reader: string | undefined,
): VerbAnswer {
	const experiment = addressed(context, ref);
	if (!experiment)
		return refused(
			context,
			"show",
			ref === "@exp" ? "no open experiment" : `no experiment ${ref}`,
			["gbench experiment --list"],
		);
	const verdicts = currentVerdicts(context.records.verdicts.of(experiment.id));
	const hidden = hiddenVariantsOf(verdicts, reader);
	const held = shownStateOf(context, experiment);
	// D18 (v1-F1): a keep waiting on a hidden variant is not named to the reader
	const shown = {
		...held,
		reasons: held.reasons.map((reason) =>
			[...hidden].some((variant) => reason.includes(`v:${variant} `))
				? "a keep waits for the person's yes"
				: reason,
		),
	};
	const rounds = roundsOf(context, experiment.id);
	const peerNames = experiment.mandate.peers.map((peer) => peer.name);
	const missing: string[] = [];
	const roundLines = rounds.flatMap((round) => {
		const onVariant = verdicts.filter((each) => each.variant === round.variant);
		const visible = visibleVerdicts(onVariant, reader);
		// exp-reading#1249: the peers filed or not; a peer reading sees only its own
		const filed = peersFiledOf(peerNames, onVariant).filter(
			(peer) => reader === undefined || peer.name === reader,
		);
		if (reader === undefined)
			for (const peer of filed)
				if (!peer.filed)
					missing.push(
						gbenchLine(
							"show",
							`v:${round.variant}`,
							"--brief",
							"--by",
							peer.name,
						),
					);
		return [
			`  v:${round.variant}  round ${round.round}  ${round.kind === "ask" ? "ask" : `${round.tries} tries`}  ${round.priced ? moneyText(round.cost) : "cost —"}  ${verdictsLine(onVariant, visible === "hidden")}`,
			...(filed.length
				? [
						`    peers: ${peersFiledText(filed)}${visible !== "hidden" && splitOf(onVariant) ? " · split" : ""}`,
					]
				: []),
			// exp-reading-3#1253: the round's try grades; a --by reader sees none
			...(reader === undefined
				? roundGradesOf(context, round).map(
						(count) => `    ${roundGradeLine(count)}`,
					)
				: []),
		];
	});
	const shownVerdicts = [
		...new Set(verdicts.map((each) => each.variant)),
	].flatMap((variant) => {
		const visible = visibleVerdicts(
			verdicts.filter((each) => each.variant === variant),
			reader,
		);
		return visible === "hidden"
			? [`  v:${variant}: hidden until you file yours`]
			: visible.map(
					(verdict) =>
						`  v:${variant}${verdictLine(verdict)}${lateMark(context, verdict)}`,
				);
	});
	const words = personWordsLines(context, experiment, hidden);
	const detail = experimentDetail(context, experimentAddress(experiment.id));
	const runSpend = detail?.runSpend ?? runSpendOf(context, experiment.question);
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`${experimentAddress(experiment.id)}  ${stateWords(shown)}`,
				spendLine(shown.spent, runSpend, experiment.mandate.budget),
				...mandateLines(experiment.mandate),
				`rounds:${rounds.length ? "" : " none yet"}`,
				...roundLines,
				`verdicts:${shownVerdicts.length ? "" : " none yet"}`,
				...shownVerdicts,
				`the person's words:${words.length ? "" : " none yet"}`,
				...words,
			].join("\n"),
			[
				...missing,
				...(rounds.length
					? [gbenchLine("show", `v:${rounds.at(-1)?.variant}`, "--brief")]
					: ["gbench resend --help"]),
			],
			EXIT.done,
			// D22 (v1-F2): --json carries the experiment, as blind as the text
			detail ? blindDetail(detail, hidden, reader) : {},
		),
		kind: "show",
	};
}

/** The variants whose verdicts a reader `--by` a peer may not see yet (D18). */
function hiddenVariantsOf(
	verdicts: VerdictRecord[],
	reader: string | undefined,
): Set<string> {
	const variants = new Set(verdicts.map((each) => each.variant));
	return new Set(
		[...variants].filter(
			(variant) =>
				visibleVerdicts(
					verdicts.filter((each) => each.variant === variant),
					reader,
				) === "hidden",
		),
	);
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
					calls: full.calls.map((call) => ({
						...call,
						rounds: call.rounds.map(({ grades: _grades, ...round }) =>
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
					[...hidden].some((variant) => event.text === `keep v:${variant}`)
				),
		),
		personWords: detail.personWords.filter(
			(words) =>
				!(words.on === "verdict" && words.variant && hidden.has(words.variant)),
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
	const children = context.records.labs
		.list()
		.flatMap((lab) => context.records.variants.ofLab(lab.name))
		.filter((each) => each.parent === name)
		.map((each) => each.name);
	const paths = experiment?.mandate.read ?? ["response.content[0].text"];
	const verdicts = currentVerdicts(context.records.verdicts.ofVariant(name));
	const visible = visibleVerdicts(verdicts, reader);
	const lines = [
		`v:${name}${variant.parent ? ` from v:${variant.parent}` : " (baseline)"}  lab:${variant.lab}${experiment ? `  ${experimentAddress(experiment.id)}` : ""}`,
		...(experiment ? [`good: ${experiment.mandate.good}`] : []),
		`what changed:${variant.changes.length ? "" : " nothing (the baseline)"}`,
		...variant.changes.map((change) => `  ${change.file}  ${change.change}`),
		// fixes#D9 (v1-X9): the change itself, capped, read by lab/ and handed in
		...diff.map((line) => `    ${line}`),
		`why:${variant.why ?? "not given"}`,
		...repliesBeside(context, name, variant.parent, paths),
		...childLines(children),
		visible === "hidden"
			? "verdicts: hidden until you file yours"
			: `verdicts:${visible.length ? "" : " none yet"}`,
		...(visible === "hidden" ? [] : verdictLines(context, visible)),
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
	const verdicts = currentVerdicts(context.records.verdicts.ofVariant(variant));
	const visible = visibleVerdicts(verdicts, reader);
	if (visible === "hidden") return ["verdicts: hidden until you file yours"];
	return [
		`verdicts:${visible.length ? "" : " none yet"}`,
		...verdictLines(context, visible),
	];
}

// ---------- the read API (D34) ----------

const verdictOfRecord = (verdict: VerdictRecord): ExperimentVerdict => ({
	variant: verdict.variant,
	kind: verdict.kind,
	what: verdict.what,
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
	return {
		id: experimentAddress(experiment.id),
		question: experiment.question,
		state: shown.state,
		spent: shown.spent,
		budget: experiment.mandate.budget,
		opened: experiment.opened,
		...(experiment.agreedAt ? { agreedAt: experiment.agreedAt } : {}),
		...(experiment.ended ? { ended: experiment.ended } : {}),
		roundCount: rounds.length,
		keptCount: kept.size,
	};
}

/** `GET /api/experiments`: newest first, open first; the labs outside any (D34, D35 (6)). */
export function experimentList(context: ExperimentContext): ExperimentList {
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
	round: HeldRound,
	verdicts: VerdictRecord[],
	peerNames: string[],
): ExperimentRound {
	const onVariant = verdicts.filter((each) => each.variant === round.variant);
	const decision = decisionOf(onVariant);
	const peers = onVariant.filter(
		(each) => each.by !== "agent" && each.state === "held",
	);
	const held = [...(decision ? [decision] : []), ...peers];
	const grades = roundGradesOf(context, round);
	const variant = context.records.variants.get(round.variant);
	return {
		lab: round.lab,
		variant: round.variant,
		round: round.round,
		kind: round.kind,
		at: new Date(round.sentMs).toISOString(),
		tryCount: round.tries,
		cost: round.priced ? round.cost : null,
		// call-labs#D14: a failed call's lab has no baseline: its first variant is compared with nothing
		dot: dotOf(
			decision,
			!variant?.parent &&
				round.variant === round.lab &&
				!context.records.labs.get(round.lab)?.error,
		),
		...(decision
			? {
					decision: {
						kind: decision.kind,
						what: decision.what,
						by: decision.agreedWords ? "agent and person" : "agent",
					},
				}
			: {}),
		peers: peers.map(verdictOfRecord),
		...(peerNames.length
			? { peersFiled: peersFiledOf(peerNames, onVariant) }
			: {}),
		disagreement: new Set(held.map((each) => each.kind)).size > 1,
		...(grades.length ? { grades } : {}),
	};
}

function callsOf(
	context: ExperimentContext,
	rounds: HeldRound[],
	verdicts: VerdictRecord[],
	peerNames: string[],
): ExperimentCallRounds[] {
	const byLab = new Map<string, ExperimentCallRounds>();
	for (const round of rounds) {
		let group = byLab.get(round.lab);
		if (!group) {
			const lab = context.records.labs.get(round.lab);
			const source = lab?.source;
			const match = context.records.variants
				.ofLab(round.lab)
				.map((variant) => variant.match)
				.filter((each) => each !== undefined)
				.at(-1);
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
				...(match ? { match } : {}),
				rounds: [],
			};
			byLab.set(round.lab, group);
		}
		group.rounds.push(roundOf(context, round, verdicts, peerNames));
	}
	return [...byLab.values()];
}

function personWordsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): PersonWords[] {
	const events = context.records.experimentEvents.of(experiment.id);
	const rounds = roundsOf(context, experiment.id);
	return [
		...events.flatMap((event, index): PersonWords[] => {
			if (event.kind === "agreed")
				return [{ on: "agreement", words: event.text ?? "", at: event.at }];
			if (event.kind !== "answered") return [];
			const asked = events[index - 1];
			const followed = event.round ? rounds[event.round - 1] : undefined;
			return [
				{
					on: "answer",
					words: event.text ?? "",
					...(asked?.kind === "asked" && asked.text
						? { asked: asked.text }
						: {}),
					// the round it followed: its variant and that variant's round
					...(followed
						? { variant: followed.variant, round: followed.round }
						: {}),
					at: event.at,
				},
			];
		}),
		...context.records.verdicts
			.of(experiment.id)
			.flatMap((verdict): PersonWords[] =>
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
	const experiment = addressed(
		context,
		id.startsWith("exp:") ? id : `exp:${id}`,
	);
	if (!experiment) return undefined;
	const verdicts = currentVerdicts(context.records.verdicts.of(experiment.id));
	const events = context.records.experimentEvents.of(experiment.id);
	const pauses = events.filter(
		(event) => event.kind === "paused" || event.kind === "continued",
	);
	return {
		...summaryOf(context, experiment),
		runSpend: runSpendOf(context, experiment.question),
		mandate: experiment.mandate,
		pause: {
			paused: experiment.paused,
			...(pauses.at(-1) ? { at: pauses.at(-1)?.at } : {}),
		},
		calls: callsOf(
			context,
			roundsOf(context, experiment.id),
			verdicts,
			experiment.mandate.peers.map((peer) => peer.name),
		),
		verdicts: verdicts.map(verdictOfRecord),
		events: events.map((event) => ({
			kind: event.kind,
			...(event.text === undefined ? {} : { text: event.text }),
			by: event.by,
			...(event.round === undefined ? {} : { round: event.round }),
			at: event.at,
		})),
		personWords: personWordsOf(context, experiment),
	};
}
