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
import { replyMissNote, replyValueAt } from "../lib/reply-paths";
import { refused } from "../lib/verb-answers";
import type { ExperimentRecord, TryRecord, VerdictRecord } from "../records";
import { BRIEF_REPLY_CHARS, BRIEF_TRIES } from "./consts";
import { mandateLines } from "./experiment-mandate";
import {
	briefPeersLine,
	peersFiledOf,
	peersFiledText,
	splitOf,
} from "./experiment-peers";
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
			: visible.map((verdict) => `  v:${variant}${verdictLine(verdict)}`);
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
						rounds: call.rounds.map((round) =>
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

const cut = (text: string): string =>
	text.length > BRIEF_REPLY_CHARS
		? `${text.slice(0, BRIEF_REPLY_CHARS)}… (cut at ${BRIEF_REPLY_CHARS} characters)`
		: text;

/** A variant's tries at the mandate's `read` paths, every round's: failed and differing first, at most `BRIEF_TRIES`,
 * and the count said whenever fewer are shown (D18). */
function replyLines(
	context: ExperimentContext,
	variant: string,
	paths: string[],
): { lines: string[]; total: number } {
	const tries = context.records.tries
		.ofVariant(variant)
		.filter((each) => each.kind === "try");
	if (tries.length === 0) return { lines: ["  no reply yet"], total: 0 };
	const first = paths[0] ?? "response.text";
	const keyOf = (each: TryRecord) =>
		each.status === "answered"
			? JSON.stringify(
					replyValueAt({ response: each.response, usage: each.usage }, first) ??
						null,
				)
			: `failed ${each.n}`;
	const counts = new Map<string, number>();
	for (const each of tries)
		counts.set(keyOf(each), (counts.get(keyOf(each)) ?? 0) + 1);
	const common = Math.max(...counts.values());
	const rank = (each: TryRecord) =>
		each.status !== "answered" ? 0 : counts.get(keyOf(each)) === common ? 2 : 1;
	const shown = [...tries]
		.sort((a, b) => rank(a) - rank(b) || a.n - b.n)
		.slice(0, BRIEF_TRIES);
	const lines = shown.flatMap((each: TryRecord) =>
		each.status !== "answered"
			? [`  v:${variant}/t:${each.n}  failed: ${each.error ?? each.status}`]
			: paths.map((path) => {
					const reply = { response: each.response, usage: each.usage };
					const value = replyValueAt(reply, path);
					const text =
						typeof value === "string" ? value : JSON.stringify(value ?? null);
					const note = value == null ? replyMissNote(reply, path) : undefined;
					return `  v:${variant}/t:${each.n}  ${path}: ${cut(text)}${note ? ` (${note})` : ""}`;
				}),
	);
	return {
		lines:
			shown.length < tries.length
				? [
						`  showing ${shown.length} of ${tries.length} tries (failed and differing first; all: gbench show v:${variant} --answers)`,
						...lines,
					]
				: lines,
		total: tries.length,
	};
}

/** The experiment a variant's rounds ran under, the newest. */
function experimentOfVariant(
	context: ExperimentContext,
	variant: string,
): ExperimentRecord | undefined {
	const id = context.records.tries
		.ofVariant(variant)
		.findLast((each) => each.experiment !== undefined)?.experiment;
	return id === undefined ? undefined : context.records.experiments.get(id);
}

/** The brief's replies, its parent's beside, both tries counts on one line so unequal sizes are seen (D18). */
function repliesBeside(
	context: ExperimentContext,
	variant: string,
	parent: string | undefined,
	paths: string[],
): string[] {
	const own = replyLines(context, variant, paths);
	if (!parent) return ["its replies:", ...own.lines];
	const theirs = replyLines(context, parent, paths);
	return [
		`tries: v:${variant} ${own.total} · parent v:${parent} ${theirs.total}`,
		"its replies:",
		...own.lines,
		`its parent's, v:${parent}:`,
		...theirs.lines,
	];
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
		visible === "hidden"
			? "verdicts: hidden until you file yours"
			: `verdicts:${visible.length ? "" : " none yet"}`,
		...(visible === "hidden" ? [] : verdictLines(visible)),
		...briefPeersLine(experiment, verdicts, reader),
	];
	return {
		...experimentAnswer(context, experiment?.id, lines.join("\n"), [
			...(variant.changes.length
				? [gbenchLine("show", `lab:${variant.lab}`, "--diff")]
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
		...verdictLines(visible),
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
