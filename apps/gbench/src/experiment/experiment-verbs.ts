// `gbench experiment` (D10, D11, D15, D20): open (or re-propose), agree, ask and answer, flag, continue, end, list;
// the page's Pause and Continue. The human's words are recorded only as the agent writes them.
import {
	EXIT,
	type ExitCode,
	keepWords,
	type VerbAnswer,
	waitingOf,
} from "@graph-bench/contracts";
import { Cost } from "../cost";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { answerOf, refused } from "../lib/verb-answers";
import type {
	ExperimentEventRecord,
	ExperimentRecord,
	VerdictRecord,
} from "../records";
import { ANSWER_HINT, ASK_HINT, HELP_LINE, WAIT_LINE } from "./consts";
import { confirmationOf } from "./experiment-confirmation";
import { saidKind } from "./experiment-judged";
import { endRosterLines } from "./experiment-late";
import type { SetupGiven } from "./experiment-mandate";
import {
	type ExperimentContext,
	heldIdeasOf,
	roundsOf,
	stopFactsOf,
} from "./experiment-rounds";
import {
	draftAgreed,
	labsNamed,
	setupNext,
	startLines,
} from "./experiment-setup";
import {
	experimentAddress,
	namedReasons,
	shownStateOf,
	spendWords,
	stateWords,
} from "./experiment-state";
import { settleHints } from "./experiment-stops";
import {
	versionOfVariant,
	versionsOf,
	versionTyped,
} from "./experiment-versions";
import { humanWaitsOf } from "./experiment-waits";
import type { TargetsSaid } from "./version-targets";

/** What a verb of the experiment is handed: the records and the project's name. */
export type ExperimentVerbContext = ExperimentContext & {
	records: { project: { name: string; folder: string } };
};

/** The setup file's format and the habit, printed by `gbench experiment --help` (D10, D20). */
export const MANDATE_EXAMPLE = [
	"one step at a time: 1 cases, 2 rubric, 3 mandate, 4 start; set the open one, ask the person to look at it on the page, record their answer with --ok",
	"step 1, the draft created: gbench experiment 'Can the report be shorter, every fact kept?' --cases tag:<tuning> --test tag:<test> --why '<one line>'",
	"step 2, the rubric file (--rubric <file|-> --why '<one line>'):",
	'  { "judged": [{ "name": "true", "asks": "Is every fact in the sources?", "guardrail": true },',
	'               { "name": "clear", "asks": "Does it read clearly at a glance?" }],',
	'    "checks": [{ "name": "length", "passes_when": "45 to 65 words", "script": "words 45-65" },',
	'               { "name": "tone", "passes_when": "no first person" }], "judge": "judges/editor.md" }',
	'step 3, the mandate file (--mandate <file|->): { "budget": 0.5, "involve": "every 2 rounds", "why": "<one line>" }',
	'  the mandate file may add: read (default ["response.content[0].text"]), peers [{ name, looks_for }], self_check: false (the person waived it)',
	"  rubric: at most 5 judged criteria, graded 1 to 10, each asked of one reply read alone; any number of checks; 2 or more in all",
	"  a check with script is run by the bench, pass or fail; without one, your agent marks it. built-ins: words 45-65 (or 45-, -65, 65 at most),",
	'    numbers-in-sources [ignore <regex>], the regex matched against each number and the up to 3 words after it ("10 years of career"); else <name> runs <name>.mjs in the scripts folder every draft prints (scripts: <path>): export default ({ reply, sources, case, arg }) =>',
	"    ({ pass, why }), or null when it has nothing to read; 10 s a reply; a throw or another shape is reported, never a pass",
	"  guardrail: true on a criterion or check: the version must not be clearly worse on it, case by case; else the guardrail is breached",
	'  scale on a judged criterion: { "1": "<what a 1 is>", … "5": "…" }, graded 1 to 5 by these anchors instead of 1 to 10',
	'  "grader" on a judged criterion: "pairwise" (default: the LLM that reads both replies and picks) or "single" (an LLM grades it alone, each reply, told "brief": "<what to flag>"; its files come with the others); a check is a programmatic grader, deterministic',
	'  threshold on a criterion or check: { "min": 4, "share": 0.9 } (a check: { "share": 0.9 }), each side meets bar or below bar; never blocks a keep',
	'    reply: a string, the answer as the judges would read it without --replies, e.g. "He led 4 teams over 13 years." (a JSON answer pretty-printed)',
	"  --checks-only: gbench compare <version> [<other>] --checks-only tries the scripts before they are guardrails, free, nothing recorded; in a draft, on the samples its cases already hold",
	'  readers: --replies <name> is <name>.mjs in the readers folder every draft prints, export default ({ reply, case }) => text; with sources "<folder>" (or --sources), kept: every compare reads them, no flag',
	"  involve: together | at-end | every <n> rounds | every $<x> | on [keep, out-of-mandate, against-good, budget <share>]",
	"  cases: 20 or more (fewer is warned, not refused), test ones optional; the baseline, drawn after the yes: 3 samples of each tuning case's current request, the test ones left out",
	"--ok, --agreed and gbench human --answer: the human's own words, as they said them; the bench cannot know they are theirs",
].join("\n");

export function experimentAnswer(
	context: ExperimentVerbContext,
	id: number | undefined,
	text: string,
	next: string[],
	exit: ExitCode = EXIT.done,
	data: unknown = {},
): VerbAnswer {
	const answer = answerOf(context, "experiment", text, next, exit, data);
	if (id === undefined) return answer;
	const address = `${answer.address}/${experimentAddress(id)}`;
	return { ...answer, address, text: `${text}\naddress: ${address}` };
}

const noneOpen = (context: ExperimentVerbContext, kind = "experiment") =>
	refused(context, kind, "no open experiment", [HELP_LINE]);

function headLines(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string[] {
	const shown = namedReasons(
		context,
		experiment,
		shownStateOf(context, experiment),
	);
	return [
		`${experimentAddress(experiment.id)}  ${stateWords(shown)}`,
		spendWords(shown.spent, experiment.mandate.budget),
	];
}

/** How to settle what still waits for the human after their words; the head line above says what it is. */
const stillDueHints = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string[] =>
	shownStateOf(context, experiment).state === "waiting for the human"
		? settleHints(stopFactsOf(context, experiment))
		: [];

/** `--agreed '<their words>'` (D4, D20): the draft runs, every part set; the baseline drawn and the self-check come first. */
export function agreed(
	context: ExperimentVerbContext,
	experiment: ExperimentRecord,
	words: string,
): VerbAnswer {
	if (experiment.state !== "draft")
		return refused(
			context,
			"experiment",
			`${experimentAddress(experiment.id)} is already agreed`,
			["gbench show '@exp'"],
		);
	const refusal = draftAgreed(context, experiment, words);
	if (refusal) return refusal;
	const at = context.clock().toISOString();
	context.records.experiments.update(experiment.id, {
		state: "agreed",
		agreedWords: words,
		agreedAt: at,
	});
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "agreed",
		text: words,
		by: "agent",
		round: roundsOf(context, experiment.id).length,
	});
	const now = context.records.experiments.get(
		experiment.id,
	) as ExperimentRecord;
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`running, agreed: “${words}”`,
				...headLines(context, now),
				...startLines(now),
			].join("\n"),
			[setupNext(context, now)],
		),
		acted: true,
	};
}

/** `--asked '…' --answer '…'` (D4, D11): recorded on the open experiment, else the last ended one; it lifts every due stop. */
export function answered(
	context: ExperimentVerbContext,
	asked: string,
	answer: string,
): VerbAnswer {
	const experiment =
		context.records.experiments.current() ??
		context.records.experiments.lastEnded();
	if (!experiment) return noneOpen(context);
	const round = roundsOf(context, experiment.id).length;
	const lifted = namedReasons(
		context,
		experiment,
		shownStateOf(context, experiment),
	).reasons;
	for (const [kind, text] of [
		["asked", asked],
		["answered", answer],
	] as const)
		context.records.experimentEvents.add({
			experiment: experiment.id,
			kind,
			text,
			by: "agent",
			round,
		});
	const now = context.records.experiments.get(
		experiment.id,
	) as ExperimentRecord;
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`asked: ${asked}`,
				`the human: "${answer}"`,
				...(experiment.state === "ended"
					? ["recorded on the ended experiment: nothing to lift"]
					: lifted.length && shownStateOf(context, now).reasons.length === 0
						? [`lifted: ${lifted.join("; ")}`]
						: []),
				...headLines(context, now),
				...stillDueHints(context, now),
			].join("\n"),
			["gbench show '@exp'"],
		),
		acted: true,
	};
}

/** `gbench human '<question>'`: a question to the human on the experiment; every send waits for their answer. */
export function asked(
	context: ExperimentVerbContext,
	experiment: ExperimentRecord,
	question: string,
): VerbAnswer {
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "asked",
		text: question,
		by: "agent",
		round: roundsOf(context, experiment.id).length,
	});
	const now = context.records.experiments.get(
		experiment.id,
	) as ExperimentRecord;
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`asked: ${question}`,
				"no send goes until they answer: ask them in the chat",
				...headLines(context, now),
				ANSWER_HINT,
			].join("\n"),
			["gbench wait '@exp'"],
			EXIT.waitingOnHuman,
		),
		acted: true,
	};
}

/** `--answer '…'` alone (ideas-and-judge#1265): the human's words nobody asked for, or their answer to a waiting `ask`.
 * They lift that `ask` and nothing else. */
export function said(
	context: ExperimentVerbContext,
	words: string,
): VerbAnswer {
	const experiment =
		context.records.experiments.current() ??
		context.records.experiments.lastEnded();
	if (!experiment) return noneOpen(context);
	const { groups, facts } = heldIdeasOf(context, experiment);
	const ask = groups
		.map((group) => waitingOf(group, facts)?.verdict)
		.find((verdict) => verdict?.kind === "ask");
	const question = context.records.experimentEvents.of(experiment.id).at(-1);
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "answered",
		text: words,
		by: "agent",
		round: roundsOf(context, experiment.id).length,
	});
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				...(question?.kind === "asked"
					? [`asked: ${question.text}`]
					: ask
						? [`asked on v:${ask.variant}: ${ask.what}`]
						: []),
				`the human: "${words}"`,
				...headLines(context, experiment),
				...stillDueHints(context, experiment),
			].join("\n"),
			["gbench show '@exp'"],
		),
		acted: true,
	};
}

/** The question an answer was given to: the one recorded with it, else the `ask` that waited then; none when unasked. */
export function questionOf(
	events: ExperimentEventRecord[],
	index: number,
	verdicts: VerdictRecord[],
): string | undefined {
	const asked = events[index - 1];
	if (asked?.kind === "asked") return asked.text;
	const at = events[index]?.at ?? "";
	const ask = verdicts.findLast(
		(verdict) => verdict.kind === "ask" && verdict.at <= at,
	);
	const answered = events
		.slice(0, index)
		.some((event) => event.kind === "answered" && ask && event.at >= ask.at);
	return answered ? undefined : ask?.what;
}

/** `--price <model>=<input>/<output>`: what the budget counts a model at that the shipped table does not know. */
export function pricedAs(
	context: ExperimentVerbContext,
	typed: string,
): VerbAnswer {
	const [, model = "", input = 0, isIn, output = 0, isOut] =
		/^(.+)=(\d*\.?\d+)(in)?\/(\d*\.?\d+)(out)?$/.exec(typed.trim()) ?? [];
	const [dear, cheap] = [Number(input), Number(output)];
	const lineOf = (price: string) =>
		gbenchLine("experiment", "--price", `${model}=${price}`);
	if (!(dear > 0 && cheap > 0))
		return refused(
			context,
			"experiment",
			"--price takes <model>=<input>/<output>, dollars a million tokens, as claude-x=3/15",
			[HELP_LINE],
		);
	if (cheap < dear && !(isIn && isOut))
		return refused(
			context,
			"experiment",
			`$${dear} in and $${cheap} out: output costs more than input as a rule, turned round?`,
			[lineOf(`${cheap}/${dear}`), lineOf(`${dear}in/${cheap}out`)],
		);
	const given = Cost.give(context.records.project.folder, model, {
		input: dear,
		output: cheap,
	});
	if ("ignored" in given)
		return refused(context, "experiment", given.ignored, [
			"gbench show '@exp'",
		]);
	// what was answered before the price came was paid too
	const counted = Cost.countOlder(context);
	return experimentAnswer(
		context,
		context.records.experiments.current()?.id,
		[
			`${model} is counted at $${dear} in and $${cheap} out a million tokens, cache reads at a tenth of the input, writes at 1.25 and 2 times; kept in .graph-bench/prices.json`,
			...(counted.length
				? [
						`${counted.length} samples from before it are counted now: ${moneyText(counted.reduce((sum, cost) => sum + cost, 0))}`,
					]
				: []),
		].join("\n"),
		["gbench show '@exp'"],
	);
}

/** `--flag out-of-mandate|against-good --why '…'` (D15): recorded in every mode, a stop where its trigger is named. */
export function flagged(
	context: ExperimentVerbContext,
	kind: string,
	why: string | undefined,
): VerbAnswer {
	if (kind !== "out-of-mandate" && kind !== "against-good")
		return refused(
			context,
			"experiment",
			`--flag takes out-of-mandate or against-good, not ${kind}`,
			[HELP_LINE],
		);
	if (!why?.trim())
		return refused(context, "experiment", "--flag needs --why '<why>'", [
			HELP_LINE,
		]);
	const experiment = context.records.experiments.current();
	if (!experiment) return noneOpen(context);
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "flag",
		text: `${kind}: ${why.trim()}`,
		by: "agent",
		round: roundsOf(context, experiment.id).length,
	});
	const shown = shownStateOf(context, experiment);
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`flagged ${kind}: ${why.trim()}`,
				...headLines(context, experiment),
				...(shown.state === "waiting for the human" ? [ASK_HINT] : []),
			].join("\n"),
			shown.state === "waiting for the human"
				? [WAIT_LINE]
				: ["gbench show '@exp'"],
		),
		acted: true,
	};
}

/** The page's Pause (D5, D23): the flag set and recorded; false when no experiment is open. */
export function paused(context: ExperimentContext): boolean {
	const experiment = context.records.experiments.current();
	if (!experiment) return false;
	if (experiment.paused) return true;
	context.records.experiments.update(experiment.id, { paused: true });
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "paused",
		by: "page",
		round: roundsOf(context, experiment.id).length,
	});
	return true;
}

/** Continue, on the page or `gbench experiment --continue` (D5). */
export function continued(
	context: ExperimentVerbContext,
	by: "agent" | "page",
): VerbAnswer {
	const experiment = context.records.experiments.current();
	if (!experiment) return noneOpen(context);
	if (!experiment.paused)
		return experimentAnswer(
			context,
			experiment.id,
			[
				"not paused: nothing to continue",
				...headLines(context, experiment),
			].join("\n"),
			["gbench show '@exp'"],
		);
	context.records.experiments.update(experiment.id, { paused: false });
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "continued",
		by,
		round: roundsOf(context, experiment.id).length,
	});
	const now = context.records.experiments.get(
		experiment.id,
	) as ExperimentRecord;
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`continued by ${by === "page" ? "the human" : "the agent"}`,
				...headLines(context, now),
			].join("\n"),
			["gbench show '@exp'"],
		),
		acted: true,
	};
}

/** The human's words recorded on an experiment, as quotes (D20). */
export function humanWordsLines(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	hiddenVariants: Set<string> = new Set(),
): string[] {
	const events = context.records.experimentEvents.of(experiment.id);
	// D18 (v1-F1): a yes on a verdict the reader may not see yet is hidden with it
	const verdicts = context.records.verdicts
		.of(experiment.id)
		.filter((verdict) => !hiddenVariants.has(verdict.variant));
	return [
		...events.flatMap((event, index) => {
			if (event.kind === "agreed")
				return [`  agreed (${event.at}): "${event.text ?? ""}"`];
			if (event.kind === "rubric")
				return [`  on the rubric (${event.at}): "${event.text ?? ""}"`];
			if (event.kind !== "answered") return [];
			// D18: an ask on a variant the reader may not see yet stays out with its verdict
			const all = context.records.verdicts.of(experiment.id);
			const asked = questionOf(events, index, all);
			const hidden = all.some(
				(each) => each.what === asked && hiddenVariants.has(each.variant),
			);
			return [
				`  ${asked === undefined ? "said" : "answered"} (${event.at})${asked && !hidden ? ` to "${asked}"` : ""}: "${event.text ?? ""}"`,
			];
		}),
		...verdicts.flatMap((verdict) =>
			verdict.agreedWords
				? [
						`  on ${versionOfVariant(context, experiment, verdict.variant)?.address ?? `v:${verdict.variant}`}'s ${saidKind(verdict.kind)} (${verdict.at}): "${verdict.agreedWords}"`,
					]
				: [],
		),
	];
}

/** When the test cases were first sent under the experiment, if ever: a reopened one says so once. */
export function testUsedAt(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string | undefined {
	const testLabs = new Set(
		labsNamed(context, experiment.mandate.cases?.testOf).map((lab) => lab.name),
	);
	if (!testLabs.size) return undefined;
	const sent = context.records.tries
		.ofExperiment(experiment.id)
		.flatMap((each) =>
			each.sentMs !== undefined &&
			testLabs.has(context.records.variants.get(each.variant)?.lab ?? "")
				? [each.sentMs]
				: [],
		);
	return sent.length ? new Date(Math.min(...sent)).toISOString() : undefined;
}

/** `exp:<n> --reopen`: an ended experiment running again as it was, nothing asked again. */
export function reopened(
	context: ExperimentVerbContext,
	address: string | undefined,
): VerbAnswer {
	const id =
		address && /^exp:\d+$/.test(address) ? Number(address.slice(4)) : undefined;
	if (id === undefined)
		return refused(context, "experiment", "--reopen names the experiment", [
			"gbench experiment exp:<n> --reopen",
			"gbench experiment --list",
		]);
	const experiment = context.records.experiments.get(id);
	if (!experiment)
		return refused(context, "experiment", `no exp:${id}`, [
			"gbench experiment --list",
		]);
	if (experiment.state !== "ended")
		return refused(
			context,
			"experiment",
			`exp:${id} is ${experiment.state === "draft" ? "a draft" : "running"}: only an ended one reopens`,
			[`gbench show 'exp:${id}'`],
		);
	const open = context.records.experiments.current();
	if (open && open.state !== "draft")
		return refused(
			context,
			"experiment",
			`exp:${open.id} is running: one at a time, end it first`,
			["gbench experiment --end"],
		);
	context.records.experiments.update(id, { state: "agreed", ended: undefined });
	context.records.experimentEvents.add({
		experiment: id,
		kind: "reopened",
		by: "agent",
		round: roundsOf(context, id).length,
	});
	const now = context.records.experiments.get(id) as ExperimentRecord;
	const used = testUsedAt(context, now);
	const spent = context.records.experiments.questionSpendOf(now.question);
	return experimentAnswer(
		context,
		id,
		[
			`reopened ${experimentAddress(id)}: ${now.question}`,
			...headLines(context, now),
			"rubric, mandate, cases, reader, sources and keeps as they were",
			...(used ? [`test set already used at ${used}`] : []),
			...(spent >= now.mandate.budget
				? [
						"budget reached: no send goes until the budget is raised: gbench experiment --mandate <file> --ok '<their words>'",
					]
				: []),
		].join("\n"),
		["gbench show '@exp'"],
	);
}

/** `--end` (D11): closed with its summary, its rounds staying readable. */
export function ended(context: ExperimentVerbContext): VerbAnswer {
	const experiment = context.records.experiments.current();
	if (!experiment) return noneOpen(context);
	const rounds = roundsOf(context, experiment.id);
	const before = heldIdeasOf(context, experiment);
	const labelOf = (variant: string) =>
		versionOfVariant(context, experiment, variant)?.label ?? `v:${variant}`;
	context.records.experiments.update(experiment.id, {
		state: "ended",
		ended: context.clock().toISOString(),
	});
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "ended",
		by: "agent",
		round: rounds.length,
	});
	const kept = [
		...new Set(
			context.records.verdicts
				.of(experiment.id)
				.filter(
					(verdict) =>
						verdict.by === "agent" &&
						verdict.kind === "keep" &&
						verdict.state === "held",
				)
				.map(({ variant }) => labelOf(variant)),
		),
	];
	const words = humanWordsLines(context, experiment);
	const roster = endRosterLines(context, experiment);
	// ideas-and-judge#1265: a keep is confirmed before the end, never after
	const unconfirmed = before.groups.flatMap((group) =>
		group.verdict?.state === "waiting" && group.verdict.kind === "keep"
			? [labelOf(group.verdict.variant)]
			: [],
	);
	const open = context.records.comparisons
		.of(experiment.id)
		.flatMap((each) => (each.ended ? [] : [`compare:${each.id}`]));
	const atEnd = experiment.mandate.involve.mode === "at-end";
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`ended ${experimentAddress(experiment.id)}: ${experiment.question}`,
				`rounds: ${rounds.length}`,
				`samples ${moneyText(context.records.experiments.spendOf(experiment.id))} here; ${spendWords(context.records.experiments.questionSpendOf(experiment.question), experiment.mandate.budget)}`,
				`kept: ${kept.length ? kept.join(", ") : "none"}`,
				...(unconfirmed.length
					? [`keeps the human did not confirm: ${unconfirmed.join(", ")}`]
					: []),
				...[...versionsOf(context, experiment).values()].flatMap((version) => {
					const said = confirmationOf(context, experiment, version.key);
					return said ? [`  ${keepWords(version.label, said)}`] : [];
				}),
				...(open.length ? [`never judged: ${open.join(", ")}`] : []),
				...roster.lines,
				words.length ? "the human's words:" : "the human's words: none",
				...words,
				...(atEnd && !unconfirmed.length ? [ASK_HINT] : []),
			].join("\n"),
			[...roster.next, "gbench experiment --list"],
		),
		acted: true,
	};
}

/** `--list` (D11): every experiment, newest first. */
export function listed(context: ExperimentVerbContext): VerbAnswer {
	const experiments = context.records.experiments.list();
	if (experiments.length === 0)
		return experimentAnswer(context, undefined, "no experiment yet", [
			HELP_LINE,
		]);
	const rows = experiments.map((experiment) => {
		const shown = shownStateOf(context, experiment);
		const kept = new Set(
			context.records.verdicts
				.of(experiment.id)
				.filter(
					(verdict) =>
						verdict.kind === "keep" &&
						verdict.state === "held" &&
						verdict.by === "agent",
				)
				.map((verdict) => verdict.variant),
		).size;
		// as show '@exp': a human wait, filed or due, is said as such
		const waits = humanWaitsOf(context, experiment);
		const versions = [...versionsOf(context, experiment).values()];
		return {
			address: experimentAddress(experiment.id),
			state:
				waits.length && shown.state !== "paused"
					? "waiting for the human"
					: stateWords(namedReasons(context, experiment, shown)),
			spent: context.records.experiments.spendOf(experiment.id),
			rounds: roundsOf(context, experiment.id).length,
			// samples and versions, as show '@exp' and the page count them
			samples: versions.reduce(
				(sum, { variants }) =>
					sum +
					variants.reduce(
						(each, { name }) =>
							each + context.records.tries.answeredOf(name).count,
						0,
					),
				0,
			),
			versions: versions.filter(({ number }) => number !== undefined).length,
			kept,
			question: experiment.question,
		};
	});
	const lines = rows.map(
		(row) =>
			`${row.address}  ${row.state}  ${moneyText(row.spent)}  ${plural(row.versions, "version")}  ${plural(row.samples, "sample")}  ${row.kept} kept  ${row.question}`,
	);
	return experimentAnswer(
		context,
		undefined,
		lines.join("\n"),
		[context.records.experiments.current() ? "gbench show '@exp'" : HELP_LINE],
		EXIT.done,
		{ experiments: rows },
	);
}

/** `--baseline v:<variant>|original` (the compare spec §1): what the next versions are compared with, until a keep. */
export function setAgainst(
	context: ExperimentVerbContext,
	experiment: ExperimentRecord,
	typed: string,
): VerbAnswer {
	const version = versionTyped(context, experiment, typed);
	if (!version)
		return refused(
			context,
			"experiment",
			`--baseline takes a version of exp:${experiment.id}, v12 or v:<variant>, or original: not ${typed}`,
			["gbench show '@exp'"],
		);
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "against",
		text: version.key,
		by: "agent",
	});
	return {
		...experimentAnswer(
			context,
			experiment.id,
			`${experimentAddress(experiment.id)}: baseline set to ${version.label}: the next versions are compared with it`,
			["gbench show '@exp'"],
		),
		acted: true,
	};
}

/**
 * `--mandate <file> --ok '<their words>'` on a running experiment: its budget or involvement changed, as the person said,
 * recorded in its history. Nothing else of it moves.
 */
export function mandateChanged(
	context: ExperimentVerbContext,
	experiment: ExperimentRecord,
	given: SetupGiven | { refused: string },
	words: string | undefined,
): VerbAnswer {
	if ("refused" in given)
		return refused(context, "experiment", given.refused, [
			"gbench experiment --help",
		]);
	if (!words?.trim())
		return refused(
			context,
			"experiment",
			`${experimentAddress(experiment.id)} is running: a changed mandate needs the person's words`,
			["gbench experiment --mandate <file> --ok '<their words>'"],
		);
	const mandate = {
		...experiment.mandate,
		...(given.budget !== undefined ? { budget: given.budget } : {}),
		...(given.involve !== undefined ? { involve: given.involve } : {}),
		...(given.confirm !== undefined ? { confirm: given.confirm } : {}),
	};
	context.records.experiments.update(experiment.id, { mandate });
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "mandate changed",
		text: words.trim(),
		by: "agent",
		round: roundsOf(context, experiment.id).length,
	});
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`${experimentAddress(experiment.id)}: mandate changed, as they said: "${words.trim()}"`,
				`budget ${moneyText(mandate.budget)}, ${mandate.involve.mode}, confirm kept versions: ${mandate.confirm?.mode ?? "ask"}, ${mandate.confirm?.samples ?? 5} samples a case`,
			].join("\n"),
			["gbench show '@exp'"],
		),
		acted: true,
	};
}

/** The rubric's names a target may take: its judged criteria and its scripts. */
const rubricNamesOf = (experiment: ExperimentRecord): string[] =>
	(experiment.rubrics.at(-1)?.checks ?? []).map(({ name }) => name);

/** `experiment --version v12 --targets 'clear,fits the posting'`: what the version was made to improve. */
export function setTargets(
	context: ExperimentVerbContext,
	experiment: ExperimentRecord,
	typedVersion: string | undefined,
	typedTargets: string,
): VerbAnswer {
	const usage =
		"gbench experiment --version v12 --targets '<criterion>,<criterion>'";
	if (!typedVersion)
		return refused(
			context,
			"experiment",
			"--targets needs --version v12: the version they are of",
			[usage],
		);
	const version = versionTyped(context, experiment, typedVersion);
	if (!version)
		return refused(
			context,
			"experiment",
			`--version takes a version of exp:${experiment.id}, v12 or v:<variant>: not ${typedVersion}`,
			["gbench show '@exp'"],
		);
	const names = rubricNamesOf(experiment);
	const targets = typedTargets
		.split(",")
		.map((each) => each.trim())
		.filter(Boolean);
	const unknown = targets.filter((each) => !names.includes(each));
	if (!targets.length || unknown.length)
		return refused(
			context,
			"experiment",
			`--targets takes the rubric's criteria, comma-separated (${names.join(", ") || "none yet"}): not ${unknown.join(", ") || "nothing"}`,
			[usage],
		);
	context.records.experimentEvents.add({
		experiment: experiment.id,
		kind: "targets",
		text: JSON.stringify({
			version: version.key,
			targets,
		} satisfies TargetsSaid),
		by: "agent",
	});
	return {
		...experimentAnswer(
			context,
			experiment.id,
			`exp:${experiment.id}: ${version.label} targets ${targets.join(", ")}: they lead its evidence`,
			[`gbench compare ${version.address}`],
		),
		acted: true,
	};
}
