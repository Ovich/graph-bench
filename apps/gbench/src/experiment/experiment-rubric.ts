// A rubric that changes (the compare spec §2, second slice). Two ways and no third: the human asked for it, and it holds at
// once with their words; or the agent proposes it, says why, and nothing changes until their yes. A proposal stops nothing.
// The experiment keeps every rubric that held, the one in force last; comparisons name theirs by number.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type {
	MandateCheck,
	MandateRubric,
	Rubric,
	RubricChanges,
	VerbAnswer,
} from "@graph-bench/contracts";
import { scriptsError } from "../lib/check-scripts";
import { gbenchLine } from "../lib/command-lines";
import { refused } from "../lib/verb-answers";
import type { ComparisonRecord, ExperimentRecord } from "../records";
import { HELP_LINE } from "./consts";
import { JUDGE_WHOLE, judgeWords, rubricOf } from "./experiment-mandate";
import { referenceOf } from "./experiment-reference";
import { roundsOf } from "./experiment-rounds";
import { experimentAddress } from "./experiment-state";
import {
	type ExperimentVerbContext,
	experimentAnswer,
} from "./experiment-verbs";
import { criteriaOf, versionsOf } from "./experiment-versions";

type Good = Pick<MandateRubric, "good" | "checks" | "judge">;
const goodIn = ({ good, checks, judge }: Good): Good => ({
	good,
	...(checks ? { checks } : {}),
	...(judge ? { judge } : {}),
});

/** What a rubric asks, as one text whatever order its keys were written in: two that ask the same are equal. */
const sameText = (rubric: Good | undefined): string => {
	const sorted = (value: unknown): unknown =>
		Array.isArray(value)
			? value.map(sorted)
			: value && typeof value === "object"
				? Object.fromEntries(
						Object.entries(value)
							.sort(([one], [other]) => (one < other ? -1 : 1))
							.map(([key, held]) => [key, sorted(held)]),
					)
				: value;
	return rubric ? JSON.stringify(sorted(goodIn(rubric))) : "";
};

/** Every rubric that held, the one in force last. */
const heldOf = ({ rubrics }: ExperimentRecord): MandateRubric[] => rubrics;

/** The rubric in force, or the draft's to agree. */
export const rubricInForce = (
	experiment: ExperimentRecord,
): MandateRubric | undefined => heldOf(experiment).at(-1);

/** Whether two rubrics ask the same. */
export const isSameRubric = (one: Good, other: Good | undefined): boolean =>
	sameText(one) === sameText(other);

/** What one rubric asks that the one before it did not, by the criteria's names. */
function changesOf(
	before: MandateRubric | undefined,
	after: MandateRubric,
): RubricChanges {
	const old = new Map((before?.checks ?? []).map((each) => [each.name, each]));
	const now = new Map((after.checks ?? []).map((each) => [each.name, each]));
	return {
		added: [...now.keys()].filter((name) => !old.has(name)),
		dropped: [...old.keys()].filter((name) => !now.has(name)),
		reworded: [...now].flatMap(([name, { passesWhen }]) =>
			old.has(name) && old.get(name)?.passesWhen !== passesWhen ? [name] : [],
		),
		...regradedOf(old, now),
	};
}

/** A criterion kept whose guardrail or script changed, in words; nothing when none did. */
function regradedOf(
	old: Map<string, MandateCheck>,
	now: Map<string, MandateCheck>,
): Pick<RubricChanges, "regraded"> {
	const regraded = [...now].flatMap(([name, check]) => {
		const was = old.get(name);
		if (!was) return [];
		return [
			!was.guardrail !== !check.guardrail &&
				`guardrail ${check.guardrail ? "on" : "off"} ${name}`,
			was.script !== check.script &&
				(check.script
					? `${name} now script ${check.script}`
					: `${name} no longer a script`),
			was.grader !== check.grader &&
				`${name} now by the ${check.grader} grader`,
			(was.scale ?? []).join("\n") !== (check.scale ?? []).join("\n") &&
				(check.scale
					? `${name} graded 1-${check.scale.length} by anchors`
					: `${name} graded 1-10`),
			check.grader === "single" &&
				was.brief !== check.brief &&
				`${name}'s brief reworded`,
		].filter((each): each is string => Boolean(each));
	});
	return regraded.length ? { regraded } : {};
}

/** How a criterion is graded, after its words: ` (guardrail)`, ` (script words 45-65, guardrail)`, ` (single grader, 1-5, guardrail)`. */
export const gradedMark = ({
	grader,
	script,
	guardrail,
	scale,
}: Pick<MandateCheck, "grader" | "script" | "guardrail" | "scale">): string => {
	const marks = [
		script ? `script ${script}` : grader === "script" ? "a check" : "",
		grader === "single" ? "single grader" : "",
		scale ? `1-${scale.length}` : "",
		guardrail ? "guardrail" : "",
	].filter(Boolean);
	return marks.length ? ` (${marks.join(", ")})` : "";
};

const shownOf = (
	rubric: MandateRubric,
	before: MandateRubric | undefined,
): Omit<Rubric, "n"> => ({
	at: rubric.at,
	criteria: criteriaOf(rubric),
	...(rubric.checks?.some((check) => check.grader === "script")
		? {
				checks: rubric.checks
					.filter((check) => check.grader === "script")
					.map(({ name, passesWhen, script, guardrail, threshold }) => ({
						name,
						passesWhen,
						...(threshold ? { threshold } : {}),
						...(script ? { script } : {}),
						...(guardrail ? { guardrail } : {}),
					})),
			}
		: {}),
	...(rubric.judge ? { judge: rubric.judge.name } : {}),
	judgeWords: judgeWords(rubric, before),
	...(rubric.humanWords ? { humanWords: rubric.humanWords } : {}),
	...(rubric.why ? { why: rubric.why } : {}),
	...(before ? { changes: changesOf(before, rubric) } : {}),
});

/** Those a judge can read, from 1: a comparison names the one it was judged by. */
export const rubricsOf = (experiment: ExperimentRecord): Rubric[] => {
	return heldOf(experiment)
		.flatMap((each) =>
			// an agreed rubric stands alone: what changed is shown only while a proposal waits for the yes
			criteriaOf(each).length ? [shownOf(each, undefined)] : [],
		)
		.map((each, at) => ({ n: at + 1, ...each }));
};

/** Each rubric's checks, a program's pass or fail, numbered as `rubricsOf` numbers the rubrics. */
export const rubricChecksOf = (
	experiment: ExperimentRecord,
): {
	name: string;
	passesWhen: string;
	script?: string;
	guardrail?: true;
}[][] =>
	heldOf(experiment)
		.filter((each) => criteriaOf(each).length)
		.map((each) =>
			(each.checks ?? [])
				.filter((check) => check.grader === "script")
				.map(({ name, passesWhen, script, guardrail }) => ({
					name,
					passesWhen,
					...(script ? { script } : {}),
					...(guardrail ? { guardrail } : {}),
				})),
		);

/** The rubric a comparison was judged by, when another holds now. */
export const olderRubricOf = (
	experiment: ExperimentRecord,
	{ setup }: ComparisonRecord,
): number | undefined => {
	const { rubric = 1 } = setup;
	return rubric < rubricsOf(experiment).length ? rubric : undefined;
};

export const rubricProposed = (
	experiment: ExperimentRecord,
): Omit<Rubric, "n"> | undefined => {
	const proposed = experiment.rubricProposed;
	return experiment.state === "agreed" && proposed
		? shownOf(proposed, heldOf(experiment).at(-1))
		: undefined;
};

/** Old and new side by side, a line a criterion, as the agent shows them in the chat. */
export function rubricLines(
	before: MandateRubric | undefined,
	after: MandateRubric,
): string[] {
	const { dropped, regraded = [] } = changesOf(before, after);
	const old = new Map(
		(before?.checks ?? []).map((each) => [each.name, each.passesWhen]),
	);
	return [
		...(before && !before.checks
			? [`  before, one sentence: ${before.good}`]
			: []),
		...(after.checks ?? []).flatMap((check) => {
			const { name, passesWhen } = check;
			const asks = `${passesWhen}${gradedMark(check)}`;
			if (!before) return [`  ${name}: ${asks}`];
			const was = old.get(name);
			if (was === undefined) return [`  added    ${name}: ${asks}`];
			// while it waits for the yes, only what the yes would change
			return was === passesWhen
				? []
				: [`  reworded ${name}: "${was}" is now "${asks}"`];
		}),
		...dropped.map((name) => `  dropped  ${name}: ${old.get(name)}`),
		...regraded.map((words) => `  regraded ${words}`),
		`  judge    ${judgeWords(after, before)}${after.judge ? JUDGE_WHOLE : ""}`,
	];
}

/** It holds from the next comparison on; one already with its judges ends under the one it began with. */
export function rubricAgreed(
	context: ExperimentVerbContext,
	experiment: ExperimentRecord,
	rubric: MandateRubric,
	words: string,
): VerbAnswer {
	const at = context.clock().toISOString();
	const now = { ...rubric, humanWords: words, at };
	const before = heldOf(experiment).at(-1);
	const { experiments, experimentEvents } = context.records;
	experiments.update(experiment.id, {
		rubrics: [...heldOf(experiment), now],
		rubricProposed: undefined,
	});
	experimentEvents.add({
		experiment: experiment.id,
		kind: "rubric",
		text: words,
		by: "agent",
		round: roundsOf(context, experiment.id).length,
	});
	const held = experiments.get(experiment.id) as ExperimentRecord;
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`rubric ${rubricsOf(held).length} of ${experimentAddress(experiment.id)} holds from the next comparison on: "${words}"`,
				// agreed, it stands alone: no rubric before it is named
				...rubricLines(undefined, now),
			].join("\n"),
			nextAfterRubric(context, held, before === undefined),
		),
		acted: true,
	};
}

/** A first rubric, or only imported comparisons judged: the self-check on the baseline first; else the last one again. */
function nextAfterRubric(
	context: ExperimentVerbContext,
	experiment: ExperimentRecord,
	isFirst: boolean,
): string[] {
	const ended = context.records.comparisons
		.of(experiment.id)
		.filter((each) => each.ended);
	if (!ended.length) return [gbenchLine("compare", "baseline", "baseline")];
	if (!isFirst && ended.some((each) => !each.setup.imported))
		return ["gbench compare --again"];
	const key = referenceOf(context, experiment).version;
	const address = versionsOf(context, experiment).get(key)?.address ?? key;
	const baseline = address === "original" ? "baseline" : address;
	return [gbenchLine("compare", baseline, baseline)];
}

/**
 * `gbench experiment --rubric <file|->`: with `--agreed`, what the human asked for; with `--why`, the agent's proposal;
 * `--rubric keep --agreed`, their no to one.
 */
export function rubricGiven(
	context: ExperimentVerbContext,
	experiment: ExperimentRecord,
	typed: string,
	text: string | undefined,
	{ words, why }: { words: string | undefined; why: string | undefined },
): VerbAnswer {
	const refusedWith = (reason: string, next = HELP_LINE) =>
		refused(context, "experiment", reason, [next]);
	if (typed === "keep") {
		if (!experiment.rubricProposed || !words)
			return refusedWith(
				"--rubric keep --agreed '<their words>' is the human's no to a proposed one",
			);
		context.records.experiments.update(experiment.id, {
			rubricProposed: undefined,
		});
		return experimentAnswer(
			context,
			experiment.id,
			`the rubric stays as it is: "${words}"`,
			["gbench show '@exp'"],
		);
	}
	const given = rubricOf(text ?? "", (path) =>
		readFileSync(resolve(context.records.project.folder, path), "utf8"),
	);
	if ("refused" in given)
		return refusedWith(`rubric refused: ${given.refused}`);
	const wrongScript = scriptsError(
		context.records.project.recordsFolder,
		given.checks,
	);
	if (wrongScript) return refusedWith(`rubric refused: ${wrongScript}`);
	if (sameText(given) === sameText(heldOf(experiment).at(-1)))
		return refusedWith(
			"nothing changes: the rubric given is the one in force",
			"gbench show '@exp'",
		);
	const at = context.clock().toISOString();
	if (words)
		return rubricAgreed(
			context,
			experiment,
			{ ...given, at, ...(why ? { why } : {}) },
			words,
		);
	if (!why)
		return refusedWith(
			"a change of the rubric is the human's: --agreed '<their words>' when they asked for it, --why '<why>' when you propose it",
		);
	const proposed = { ...given, at, why };
	context.records.experiments.update(experiment.id, {
		rubricProposed: proposed,
	});
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`a change of the rubric proposed, for the human: ${why}`,
				...rubricLines(heldOf(experiment).at(-1), proposed),
				"nothing changes and nothing stops until their yes: show them both in the chat",
			].join("\n"),
			[
				gbenchLine("experiment", "--agreed", "<their words>"),
				gbenchLine(
					...["experiment", "--rubric", "keep", "--agreed", "<their words>"],
				),
			],
		),
		acted: true,
	};
}
