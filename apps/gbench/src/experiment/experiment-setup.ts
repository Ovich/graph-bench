// Starting an experiment: a draft created with its question and cases, its parts set in any order (each replacing the last,
// each with its why), the person's yes, the baseline drawn (the cases' current requests, never a part to agree), the
// self-check, then versions. Only the current state is kept: no part has a history.

import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	type ComparisonNumbers,
	type ExperimentSetup,
	type InvolveMode,
	involveWordsOf,
	type Mandate,
	type MandateCheck,
	type MandateRubric,
	type SetupPart,
	type SetupStep,
	type StepOk,
	type VerbAnswer,
	type WizardStep,
} from "@graph-bench/contracts";
import { isReader, readerFileOf, scriptsError } from "../lib/check-scripts";
import { gbenchLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { refused } from "../lib/verb-answers";
import type { ExperimentRecord, RetestAgreement } from "../records";
import { caseRowsOf } from "./case-list";
import { originOf, originWords, unrecordedOf } from "./case-origin";
import {
	BASELINE_TRIES,
	HELP_LINE,
	SELF_CHECK_CONSISTENCY_LEAST,
	SELF_CHECK_RETEST_EXACT_LEAST,
	SELF_CHECK_RETEST_WITHIN_LEAST,
} from "./consts";
import { lastKept } from "./experiment-confirmation";
import { drawLine } from "./experiment-draws";
import {
	type CasesTyped,
	casesTyped,
	emptyMandate,
	INVOLVE_FORM,
	involveOf,
	type MandateRefusal,
	rubricOf,
	SETUP_PARTS,
	type SetupGiven,
	setupFileOf,
} from "./experiment-mandate";
import { type ExperimentContext, roundsOf } from "./experiment-rounds";
import { isSameRubric, rubricsOf } from "./experiment-rubric";
import { experimentAddress } from "./experiment-state";
import { experimentAnswer } from "./experiment-verbs";
import { criteriaOf, ORIGINAL, versionsOf } from "./experiment-versions";

const PART_WORDS: Record<SetupPart, string> = {
	cases: "cases",
	rubric: "rubric",
	budget: "budget",
	involve: "involvement",
};

/** The command that sets each step, as a `next:` line shows it; the start has nothing to set, only the yes. */
const STEP_LINES: Record<Exclude<WizardStep, "start">, string> = {
	cases: gbenchLine(
		...["experiment", "--cases", "tag:<tag>", "--test", "tag:<tag>"],
		...["--why", "<why>"],
	),
	rubric: gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>"),
	mandate: gbenchLine("experiment", "--mandate", "<file>"),
};

/** The flag that sets each part: a part's step's. */
const PART_LINES: Record<SetupPart, string> = {
	cases: STEP_LINES.cases,
	rubric: STEP_LINES.rubric,
	budget: STEP_LINES.mandate,
	involve: STEP_LINES.mandate,
};

/** The person's ok on the open step, their words; on the start, their yes. */
export const OK_LINE = gbenchLine("experiment", "--ok", "<their words>");

/** A draft's steps, in their fixed order. */
export const WIZARD: readonly WizardStep[] = [
	"cases",
	"rubric",
	"mandate",
	"start",
];

/** The step a part is set on. */
const stepOfPart = (part: SetupPart): WizardStep =>
	part === "budget" || part === "involve" ? "mandate" : part;

/** What the agent asks the person, the step on the page before them; their answer is the ok. */
const ASKS: Record<WizardStep, string> = {
	cases:
		"The cases are on the page, step 1. Are these the right tuning set, and test set for the end?",
	rubric: "The rubric is on the page, step 2. Does it grade what matters?",
	mandate:
		"The budget and when I ask you are on the page, step 3. Are they right?",
	start: "The whole experiment is on the page, step 4. Shall I start it?",
};

/** The person's oks so far, in order. */
export const oksOf = (experiment: ExperimentRecord): StepOk[] =>
	experiment.mandate.oks ?? [];

/** The open step: the first without the person's ok. */
export const openStepOf = (experiment: ExperimentRecord): WizardStep =>
	WIZARD.find((step) => !oksOf(experiment).some((ok) => ok.step === step)) ??
	"start";

/** `step 2 rubric`, as answers name a step. */
const stepName = (step: WizardStep) =>
	`step ${WIZARD.indexOf(step) + 1} ${step}`;

const isSet = (experiment: ExperimentRecord, part: SetupPart): boolean => {
	const { mandate } = experiment;
	switch (part) {
		case "cases":
			return mandate.cases !== undefined;
		case "rubric":
			return experiment.rubrics.length > 0;
		case "budget":
			return mandate.budget > 0;
		case "involve":
			return !mandate.parts || "involve" in mandate.parts;
	}
};

/** The cases a verdict is asked to stand on, as the help says: fewer is warned, never refused. */
export const CASES_ASKED = 20;

/** Fewer cases than asked, in words; nothing when there are enough. */
export const fewerCasesOf = (
	cases: Mandate["cases"] | undefined,
): string | undefined =>
	cases && cases.count < CASES_ASKED
		? `${cases.count} cases, fewer than the ${CASES_ASKED} asked: only a large difference can show; add cases to the tags for more`
		: undefined;

/** Where the project's own scripts and readers are: one line, so no agent guesses the bench's home. */
export const foldersLine = (context: ExperimentContext): string => {
	const folder = context.records.project.recordsFolder;
	return `scripts: ${join(folder, "checks")}, readers: ${join(folder, "readers")}`;
};

/** The parts still missing before the person's yes. */
export const missingOf = (experiment: ExperimentRecord): SetupPart[] =>
	SETUP_PARTS.filter((part) => !isSet(experiment, part));

/** Whether a step's content is there: the start's, every part. */
export const isStepSet = (
	experiment: ExperimentRecord,
	step: WizardStep,
): boolean =>
	step === "start"
		? missingOf(experiment).length === 0
		: SETUP_PARTS.filter((part) => stepOfPart(part) === step).every((part) =>
				isSet(experiment, part),
			);

/** The four steps as the page reads them: closed with the person's words, the open one, the later ones. */
export function wizardOf(
	experiment: ExperimentRecord,
): NonNullable<ExperimentSetup["wizard"]> {
	const open = WIZARD.indexOf(openStepOf(experiment));
	return WIZARD.map((step, at) => {
		const ok = oksOf(experiment).find((each) => each.step === step);
		return {
			step,
			state: at < open ? "closed" : at === open ? "current" : "later",
			set: isStepSet(experiment, step),
			...(ok ? { ok: ok.words } : {}),
		};
	});
}

/** The answer's line on the open step: what to set, or what to ask the person. */
function stepLine(experiment: ExperimentRecord): string {
	const step = openStepOf(experiment);
	return isStepSet(experiment, step)
		? `${stepName(step)} is on the page: ask the person "${ASKS[step]}", then record their answer`
		: `${stepName(step)} is open: set it, then the person's ok`;
}

/** The cases typed, counted against the labs: a tag must hold labs already recorded, a lab must be one. */
function casesRead(
	context: ExperimentContext,
	typed: CasesTyped,
): NonNullable<Mandate["cases"]> | { refused: string; next?: string } {
	const { labs } = context.records;
	const count = (name: string) => {
		const tag = /^tag:(.+)$/.exec(name)?.[1];
		return tag ? labs.tagged(tag).length : labs.get(name) ? 1 : 0;
	};
	for (const name of [typed.of, typed.testOf].filter(Boolean) as string[])
		if (!count(name))
			return {
				refused: `cases: no ${name.startsWith("tag:") ? `lab tagged ${name.slice(4)}` : `lab ${name}`}: not yet recorded; open its labs from recorded runs first, then --cases`,
				next: gbenchLine(
					"lab",
					"--from-runs",
					"<graph_id>",
					"--call",
					"<node>",
					"--tag",
					name.replace(/^tag:/, ""),
				),
			};
	// recorded-cases: a case is the graph's own recorded call, never a request written or imported by hand
	for (const name of [typed.of, typed.testOf].filter(Boolean) as string[]) {
		const unrecorded = unrecordedOf(context.records, labsNamed(context, name));
		if (unrecorded.length) {
			const shown = unrecorded.slice(0, 5).map((lab) => lab.name);
			const tag = /^tag:(.+)$/.exec(name)?.[1] ?? name;
			return {
				refused: `cases: ${unrecorded.length} of ${name} not from the graph (${shown.join(", ")}${unrecorded.length > shown.length ? ", …" : ""}): a case is a recorded call; open them from recorded runs instead`,
				next: gbenchLine(
					"lab",
					"--from-runs",
					"<graph_id>",
					"--call",
					"<node>",
					"--tag",
					`${tag}-rec`,
				),
			};
		}
	}
	const testCount = typed.testOf ? count(typed.testOf) : 0;
	return {
		count: count(typed.of) + testCount,
		testCount,
		of: typed.of,
		...(typed.testOf ? { testOf: typed.testOf } : {}),
		source:
			typed.source ??
			`${typed.of}${typed.testOf ? `, test ${typed.testOf}` : ""}`,
	};
}

/** The baseline's labs, each its unchanged call. */
const baselineLabs = (
	context: ExperimentContext,
	baseline: string,
): string[] => {
	const tag = /^tag:(.+)$/.exec(baseline)?.[1];
	if (tag) return context.records.labs.tagged(tag).map(({ name }) => name);
	if (baseline.startsWith("v:"))
		return [context.records.variants.get(baseline.slice(2))?.lab ?? ""];
	return [baseline];
};

/** About what drawing the baseline costs: its samples' mean cost so far, a case its samples. */
function estimateOf(
	context: ExperimentContext,
	mandate: Mandate,
): number | undefined {
	if (!mandate.baseline || !mandate.cases) return undefined;
	const costs = baselineLabs(context, mandate.baseline)
		.flatMap((lab) => context.records.tries.ofVariant(lab))
		.flatMap((each) => (each.kind === "try" ? (each.cost ?? []) : []));
	if (!costs.length) return undefined;
	const mean = costs.reduce((sum, cost) => sum + cost, 0) / costs.length;
	return (
		mean * BASELINE_TRIES * (mandate.cases.count - mandate.cases.testCount)
	);
}

/** Whether a finished self-check holds: no side favoured on any criterion, the same pick both ways round most of the time. */
export function selfCheckHolds(numbers: ComparisonNumbers): boolean {
	return selfCheckVerdict(numbers, []).state === "passed";
}

/** A self-check's verdict and why, one line: what failed or was not measured, and what to do. */
export interface SelfCheckVerdict {
	state: "passed" | "failed" | "unmeasured";
	why: string;
}

const percent = (part: number, of: number): string =>
	`${Math.round((100 * part) / of)} %`;

/**
 * A finished self-check, each part checked its own way. The pairwise judge: no side favoured and the same pick both ways
 * round. Each single grader: the judge, not the writer (test–retest): fresh judges grading the same replies again give
 * the same grade, or one apart. The writer's own spread between replies is data, never the judge's fault, so a single
 * criterion's win rate between two halves of the baseline is not read. What could not be measured is `unmeasured`, never
 * a failure.
 */
export function selfCheckVerdict(
	numbers: ComparisonNumbers,
	retest: readonly RetestAgreement[],
): SelfCheckVerdict {
	const pairwise = numbers.evidence.filter(
		(each) => each.grader === "pairwise",
	);
	const failed: string[] = [];
	const unmeasured: string[] = [];
	const held: string[] = [];
	if (pairwise.length) {
		const favoured = pairwise.filter(
			({ ci95: [low, high] }) => low > 0.5 || high < 0.5,
		);
		if (favoured.length)
			failed.push(
				`${favoured.map((each) => each.criterion).join(", ")}: one side favoured`,
			);
		const { consistency } = numbers;
		if (!consistency || consistency.of === 0)
			unmeasured.push(
				"the pairwise judge's consistency: no pair was shown both ways round",
			);
		else if (consistency.count / consistency.of < SELF_CHECK_CONSISTENCY_LEAST)
			failed.push(
				`the pairwise judge picked the same both ways round ${percent(consistency.count, consistency.of)}, under ${percent(SELF_CHECK_CONSISTENCY_LEAST, 1)}`,
			);
		else
			held.push(
				`pairwise ${percent(consistency.count, consistency.of)} consistent`,
			);
	}
	for (const each of retest) {
		if (each.of === 0) {
			unmeasured.push(
				`${each.criterion}: no reply graded twice (no reply to grade, or its second judges gave none)`,
			);
			continue;
		}
		const exact = each.exact / each.of;
		const within = each.withinOne / each.of;
		const said = `${each.criterion} graded again ${percent(each.exact, each.of)} the same, ${percent(each.withinOne, each.of)} within one, of ${each.of}`;
		if (
			exact >= SELF_CHECK_RETEST_EXACT_LEAST &&
			within >= SELF_CHECK_RETEST_WITHIN_LEAST
		)
			held.push(said);
		else
			failed.push(
				`${said}: under ${percent(SELF_CHECK_RETEST_EXACT_LEAST, 1)} the same or ${percent(SELF_CHECK_RETEST_WITHIN_LEAST, 1)} within one`,
			);
	}
	if (failed.length)
		return {
			state: "failed",
			why: `${failed.join("; ")}: revise the rubric with the person's yes, then check again`,
		};
	if (unmeasured.length || !held.length)
		return {
			state: "unmeasured",
			why: `not measured: ${unmeasured.length ? unmeasured.join("; ") : "no part of the rubric can be checked against itself"}`,
		};
	return { state: "passed", why: held.join("; ") };
}

/** The newest finished self-check under the rubric in force, and whether it held. */
export function selfCheckOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): { n: number; passed: boolean; state: string; why?: string } | undefined {
	const n = rubricsOf(experiment).length;
	const last = context.records.comparisons
		.of(experiment.id)
		.findLast(
			({ setup, ended }) =>
				ended &&
				setup.kind === "selfCheck" &&
				(setup.rubric ?? 1) === n &&
				setup.selfCheck !== undefined,
		);
	return (
		last && {
			n: last.id,
			passed: last.setup.selfCheck === "passed",
			state: last.setup.selfCheck ?? "failed",
			...(last.setup.selfCheckWhy ? { why: last.setup.selfCheckWhy } : {}),
		}
	);
}

/** Whether versions wait for the self-check: an experiment started as a draft, the check not waived, none held yet. */
export function selfCheckDue(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): boolean {
	return (
		experiment.state === "agreed" &&
		experiment.mandate.parts !== undefined &&
		experiment.mandate.selfCheck !== false &&
		!selfCheckOf(context, experiment)?.passed
	);
}

/** Whether the baseline has answers under the experiment. */
const isDrawn = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
): boolean =>
	(versionsOf(context, experiment).get(ORIGINAL)?.variants ?? []).some(
		({ name }) => context.records.tries.answeredOf(name).count > 0,
	) || roundsOf(context, experiment.id).length > 0;

/** The steps from the question to running, each done, current or missing; one current at most. */
export function stepsOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): ExperimentSetup["steps"] {
	const isDraft = experiment.state === "draft";
	// a start's steps: a draft's, a running one's until its self-check holds; none for one from before drafts, or ended
	if (!isDraft && !selfCheckDue(context, experiment)) return [];
	const missing = new Set(missingOf(experiment));
	const drawn = !isDraft && isDrawn(context, experiment);
	const checked = !isDraft && !selfCheckDue(context, experiment);
	const done: Record<SetupStep, boolean> = {
		question: true,
		cases: !missing.has("cases"),
		rubric: !missing.has("rubric"),
		budget: !missing.has("budget") && !missing.has("involve"),
		"your yes": !isDraft,
		"baseline drawn": drawn || checked,
		"self-check": checked,
		running: checked,
	};
	const order = Object.keys(done) as SetupStep[];
	// the first not done of the yes and after; before it, every missing part is
	const current = isDraft
		? missing.size
			? undefined
			: "your yes"
		: order.find((step) => !done[step]);
	return order.map((step) => ({
		step,
		state: done[step] ? "done" : step === current ? "current" : "missing",
	}));
}

/** The one `next:` line of a draft or a start: what it needs first. */
/** The next lines of a draft's answer: complete, with scripts and samples to try them on, the free dry run before the yes. */
export function setupNexts(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string[] {
	const next = setupNext(context, experiment);
	if (experiment.state !== "draft" || next !== OK_LINE) return [next];
	const dry =
		openStepOf(experiment) === "rubric"
			? dryRunLine(context, experiment)
			: undefined;
	return dry ? [dry, next] : [next];
}

/**
 * `gbench compare <v> original --checks-only` on a complete draft whose rubric names a script: the version kept last by the
 * experiment that last sent on the draft's tuning cases, else `<version>`: a dropped version is no one to try.
 */
function dryRunLine(
	context: ExperimentContext,
	draft: ExperimentRecord,
): string | undefined {
	const rubric = draft.rubricProposed ?? draft.rubrics.at(-1);
	if (!rubric?.checks?.some((check) => check.script)) return undefined;
	const of = draft.mandate.cases?.of;
	const tag = of && /^tag:(.+)$/.exec(of)?.[1];
	const labs = new Set(
		tag
			? context.records.labs.tagged(tag).map((lab) => lab.name)
			: of
				? [of]
				: [],
	);
	const touches = (version: { cases: ReadonlyMap<string, { lab: string }> }) =>
		[...version.cases.values()].some((variant) => labs.has(variant.lab));
	// newest first, as --checks-only in a draft finds them
	for (const each of context.records.experiments.list()) {
		if (each.id === draft.id || each.state === "draft") continue;
		const versions = [...versionsOf(context, each).values()].filter(touches);
		if (!versions.length) continue;
		const kept = lastKept(context, each);
		return gbenchLine(
			"compare",
			kept && kept.key !== ORIGINAL ? kept.address : "<version>",
			ORIGINAL,
			"--checks-only",
		);
	}
	return undefined;
}

export function setupNext(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string {
	if (experiment.state === "draft") {
		const step = openStepOf(experiment);
		return isStepSet(experiment, step) || step === "start"
			? OK_LINE
			: STEP_LINES[step];
	}
	// the baseline is the cases' current requests: a named one from before drafts, else the tuning cases themselves
	const drawn = experiment.mandate.baseline ?? experiment.mandate.cases?.of;
	if (!isDrawn(context, experiment) && drawn) return drawLine(drawn);
	const check = selfCheckOf(context, experiment);
	if (check && !check.passed)
		return gbenchLine("experiment", "--rubric", "<file>", "--why", "<why>");
	return selfCheckDue(context, experiment)
		? gbenchLine("compare", "baseline", "baseline")
		: "gbench show '@exp'";
}

/** What is still missing, as every draft answer ends. */
const warningsOf = (experiment: ExperimentRecord): string[] => {
	const fewer = fewerCasesOf(experiment.mandate.cases);
	return fewer ? [`warning: ${fewer}`] : [];
};

function missingLine(experiment: ExperimentRecord): string {
	return stepLine(experiment);
}

const TRIGGERS = {
	keep: "a version is kept",
	"out-of-mandate": "it goes beyond what you agreed",
	"against-good": "a version does worse on what is good",
};

/** When the agent asks the person, as the page says it. */
function involveSaid(involve: InvolveMode): string {
	switch (involve.mode) {
		case "together":
			return "you decide each step with the agent";
		case "at-end":
			return "the agent goes on alone and shows you at the end";
		case "every rounds":
			return `the agent shows you every ${involve.rounds} rounds of sends`;
		case "every dollars":
			return `the agent shows you every $${involve.dollars}`;
		case "on":
			return `the agent asks you before ${involve.triggers
				.map((each) =>
					each.trigger === "budget"
						? `${Math.round(each.share * 100)}% of the budget is spent`
						: TRIGGERS[each.trigger],
				)
				.join(", or ")}`;
	}
}

/** The rubric whole, as a draft shows it; a script's pass rate on the baseline once the self-check ran it. */
const wholeOf = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	rubric: MandateRubric,
) => {
	const check = selfCheckOf(context, experiment);
	const pairs = check ? context.records.comparisons.pairsOf(check.n) : [];
	const baselineOf = (name: string) => {
		const marks = pairs.flatMap((pair) =>
			[pair.checks?.a[name], pair.checks?.b[name]].flatMap((mark) =>
				mark ? [mark.pass] : [],
			),
		);
		return marks.length
			? { baseline: { count: marks.filter(Boolean).length, of: marks.length } }
			: {};
	};
	const dry = experiment.mandate.dryRun;
	// figures from a run under this rubric and this very check: a changed check, or another rubric, shows none
	const dryRunOf = (check: MandateCheck) => {
		const ran =
			dry?.rubric === experiment.rubrics.length
				? dry.checks.find(
						(each) =>
							each.name === check.name &&
							each.script === check.script &&
							Boolean(each.isGuardrail) === Boolean(check.guardrail),
					)
				: undefined;
		return dry && ran
			? {
					dryRun: {
						a: { name: dry.a, ...ran.a },
						b: { name: dry.b, ...ran.b },
						...(ran.guardrail ? { guardrail: ran.guardrail } : {}),
					},
				}
			: {};
	};
	return {
		criteria: criteriaOf(rubric),
		checks: (rubric.checks ?? [])
			.filter((each) => each.grader === "script")
			.map((check) => ({
				name: check.name,
				passesWhen: check.passesWhen,
				...(check.guardrail ? { guardrail: check.guardrail } : {}),
				...(check.threshold ? { threshold: check.threshold } : {}),
				...(check.script
					? {
							script: check.script,
							...baselineOf(check.name),
							...dryRunOf(check),
						}
					: {}),
			})),
		...(rubric.judge ? { judge: rubric.judge } : {}),
	};
};

/** The labs a cases name holds: a tag's, oldest first, or the one lab. */
export const labsNamed = (context: ExperimentContext, name?: string) => {
	if (!name) return [];
	const tag = /^tag:(.+)$/.exec(name)?.[1];
	if (tag) return context.records.labs.tagged(tag);
	const lab = context.records.labs.get(name);
	return lab ? [lab] : [];
};

/** The start as the page and `--json` read it: each part's current state, the steps. */
export function setupOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	/** The page's read lists each case; the CLI's answers stay short. */
	withCases = false,
): ExperimentSetup {
	const { mandate } = experiment;
	const why = (part: SetupPart) => {
		const said = mandate.parts?.[part];
		return said ? { why: said } : {};
	};
	const rubric = experiment.rubrics.at(-1);
	const estimate = estimateOf(context, mandate);
	const check = selfCheckOf(context, experiment);
	return {
		steps: stepsOf(context, experiment),
		...(experiment.state === "draft" ? { wizard: wizardOf(experiment) } : {}),
		missing: missingOf(experiment).map((part) => PART_WORDS[part]),
		...(mandate.baseline ? { baseline: { name: mandate.baseline } } : {}),
		...(mandate.cases
			? {
					cases: {
						...mandate.cases,
						...why("cases"),
						...(fewerCasesOf(mandate.cases)
							? { fewer: fewerCasesOf(mandate.cases) }
							: {}),
						...(withCases
							? {
									list: caseRowsOf(
										labsNamed(context, mandate.cases.of),
										labsNamed(context, mandate.cases.testOf),
										(lab) => {
											const origin = originOf(context.records, lab);
											return {
												origin: originWords(origin),
												fromGraph: origin.recorded,
												...(origin.recorded
													? { originAddress: origin.address }
													: {}),
											};
										},
									),
								}
							: {}),
					},
				}
			: {}),
		...(rubric
			? {
					rubric: {
						...wholeOf(context, experiment, rubric),
						...why("rubric"),
					},
				}
			: {}),
		...(mandate.budget > 0
			? {
					budget: {
						dollars: mandate.budget,
						...(estimate !== undefined ? { estimate } : {}),
						...why("budget"),
					},
				}
			: {}),
		...(isSet(experiment, "involve")
			? {
					involve: {
						words: involveSaid(mandate.involve),
						...why("involve"),
					},
				}
			: {}),
		...(mandate.given ? { given: mandate.given } : {}),
		...(mandate.touched && experiment.state === "draft"
			? { touched: mandate.touched === "involve" ? "budget" : mandate.touched }
			: {}),
		...(check ? { selfCheck: check } : {}),
	};
}

/** How many of an experiment's cases don't trace to a recorded call: drafted before the rule, shown, never refused after. */
export function notFromGraphOf(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): number {
	const cases = experiment.mandate.cases;
	if (!cases) return 0;
	return unrecordedOf(context.records, [
		...labsNamed(context, cases.of),
		...labsNamed(context, cases.testOf),
	]).length;
}

/** The cases in words: named, the tuning and test counts with their names; of before, as they were given. */
function casesWords(cases: NonNullable<Mandate["cases"]>): string {
	const said = cases.of
		? `tuning set ${cases.count - cases.testCount} (${cases.of}), test set ${cases.testCount}${cases.testOf ? ` (${cases.testOf})` : ""}`
		: `${cases.count}, test set ${cases.testCount}`;
	const named = `${cases.of}${cases.testOf ? `, test ${cases.testOf}` : ""}`;
	return cases.source && cases.source !== named
		? `${said}, ${cases.source}`
		: said;
}

/** `gbench show '@draft' --md`: plain markdown, the page's words, to paste into the chat unchanged. */
export function setupMarkdown(
	context: ExperimentContext,
	experiment: ExperimentRecord,
): string {
	const setup = setupOf(context, experiment);
	const cell = (text: string) =>
		text.replaceAll("|", "\\|").replace(/\n/g, " ");
	const said = (why?: string) => (why ? ` (${why})` : "");
	const rubric = setup.rubric;
	return [
		`# ${experimentAddress(experiment.id)}, ${experiment.state === "draft" ? "draft" : "starting"}: ${experiment.question}`,
		"",
		"## cases",
		setup.cases
			? `${casesWords(setup.cases)}${said(setup.cases.why)}\n\nThe baseline is these cases' current requests, drawn after the yes.`
			: "missing",
		"",
		"## rubric",
		...(rubric
			? [
					...(rubric.why ? [rubric.why, ""] : []),
					`Judged (${rubric.criteria.length} of at most 5):`,
					"",
					"| name | question | graded by | guardrail |",
					"| --- | --- | --- | --- |",
					...rubric.criteria.map(
						({ name, asks, guardrail, grader, scale }) =>
							`| ${cell(name)} | ${cell(asks)} | LLM grader, ${grader}, ${scale ? `1-${scale.length}` : "1-10"} | ${guardrail ? "guardrail" : ""} |`,
					),
					...rubric.criteria.flatMap(({ name, scale, brief }) =>
						scale || brief
							? [
									"",
									`${name}:`,
									...(brief ? ["", `> ${brief}`] : []),
									...(scale
										? ["", ...scale.map((line, at) => `${at + 1}. ${line}`)]
										: []),
								]
							: [],
					),
					"",
					`Checks (${rubric.checks.length}):`,
					"",
					"| name | passes when | graded by | guardrail | baseline |",
					"| --- | --- | --- | --- | --- |",
					...rubric.checks.map(
						({ name, passesWhen, guardrail, script, baseline }) =>
							`| ${cell(name)} | ${cell(passesWhen)} | ${script ? `script \`${cell(script)}\`` : "you, with gbench grade"} | ${guardrail ? "guardrail" : ""} | ${baseline ? `${baseline.count}/${baseline.of}` : ""} |`,
					),
					"",
					rubric.judge
						? `Judge brief, ${rubric.judge.name}:\n\n${rubric.judge.text
								.split("\n")
								.map((line) => `> ${line}`)
								.join("\n")}`
						: "Judge brief: none",
				]
			: ["missing"]),
		"",
		"## budget",
		setup.budget
			? `${moneyText(setup.budget.dollars)}${setup.budget.estimate !== undefined ? `; the baseline drawn, about ${moneyText(setup.budget.estimate)}` : ""}${said(setup.budget.why)}`
			: "missing",
		"",
		"## involvement",
		setup.involve
			? `${setup.involve.words}${said(setup.involve.why)}`
			: "missing",
		"",
		"## missing",
		setup.missing.length ? setup.missing.join(", ") : "nothing",
		"",
		experiment.state === "draft"
			? `## Waiting for you: ${isStepSet(experiment, openStepOf(experiment)) ? `your ok on ${stepName(openStepOf(experiment))}` : `${stepName(openStepOf(experiment))}, being set`}`
			: "## Nothing needed from you",
	].join("\n");
}

/** `gbench show '@draft'` without `--md`: the same, as the agent reads it, and its one `next:`. */
export function setupShown(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	isMarkdown: boolean,
): VerbAnswer {
	const text = setupMarkdown(context, experiment);
	const answer = experimentAnswer(
		context,
		experiment.id,
		[
			text,
			"",
			...warningsOf(experiment),
			missingLine(experiment),
			foldersLine(context),
		].join("\n"),
		setupNexts(context, experiment),
		0,
		setupOf(context, experiment),
	);
	// pasted into the chat unchanged: the markdown alone
	return isMarkdown ? { ...answer, text } : answer;
}
/** A part as its answer line says it. */
function partWords(
	experiment: ExperimentRecord,
	part: SetupPart,
): string | undefined {
	const { mandate } = experiment;
	const rubric = experiment.rubrics.at(-1);
	switch (part) {
		case "cases":
			return mandate.cases && casesWords(mandate.cases);
		case "rubric":
			if (!rubric) return undefined;
			if (!rubric.checks)
				return `one sentence, nothing to grade: ${rubric.good}`;
			{
				const checks = rubric.checks.filter((each) => each.grader === "script");
				const run = checks.filter((each) => each.script).length;
				const guardrails = rubric.checks.filter(
					(each) => each.guardrail,
				).length;
				const own = rubric.checks.filter((each) => each.grader === "single");
				return `${criteriaOf(rubric).length} judged of at most 5${own.length ? ` (${plural(own.length, "single grader")}: ${own.map((each) => each.name).join(", ")})` : ""}, ${plural(checks.length, "check")}${run ? ` (${run} run by the bench)` : ""}${
					guardrails
						? `, ${plural(guardrails, "guardrail")}: ${rubric.checks
								.filter((each) => each.guardrail)
								.map((each) => each.name)
								.join(", ")}`
						: ""
				}${rubric.judge ? `, brief ${rubric.judge.name}` : ""}`;
			}
		case "budget":
			return mandate.budget > 0 ? moneyText(mandate.budget) : undefined;
		case "involve":
			return isSet(experiment, "involve")
				? involveWordsOf(mandate.involve)
				: undefined;
	}
}

const refusedWith = (
	context: ExperimentContext,
	why: string,
	next = HELP_LINE,
) => refused(context, "experiment", why, [next]);

/** The parts typed as flags, one or more, read into what a setup file gives. */
export function flagsGiven(
	context: ExperimentContext,
	flags: {
		baseline?: string;
		cases?: string;
		test?: string;
		source?: string;
		rubric?: string;
		budget?: string;
		involve?: string;
		replies?: string;
		sources?: string;
		/** `--mandate <file>`: step 3 in one file, the budget and the involvement (with read, peers, self_check). */
		mandate?: boolean;
		/** A whole setup, every part, handed by the instance's own callers (tests, seeding); no CLI flag gives it. */
		whole?: boolean;
	},
	text: string | undefined,
	question?: string,
): SetupGiven | MandateRefusal {
	const readFile = (path: string) =>
		readFileSync(resolve(context.records.project.folder, path), "utf8");
	const file =
		flags.mandate || flags.whole
			? setupFileOf(question, text ?? "", readFile)
			: { whys: {} };
	if ("refused" in file) return file;
	if (flags.mandate && (file.casesTyped || file.rubric))
		return {
			refused: `--mandate is step 3: budget, involve (and read, peers, self_check); ${file.casesTyped ? "the cases are step 1's" : "the rubric is step 2's"}`,
			next: file.casesTyped ? STEP_LINES.cases : STEP_LINES.rubric,
		};
	if (
		flags.mandate &&
		file.budget === undefined &&
		file.involve === undefined &&
		file.confirm === undefined
	)
		return {
			refused:
				'--mandate: { "budget": <dollars>, "involve": "<mode>", "confirm": { "mode": "ask" | "auto" | "off", "samples": 5 }, "why": "<why>" }',
		};
	const given: SetupGiven = file;
	const typed: SetupPart[] = [];
	// a mandate file's parts say why, in the file or by --why, as flags do
	if (flags.mandate)
		for (const part of ["budget", "involve"] as const)
			if (given[part] !== undefined) typed.push(part);
	if (flags.baseline !== undefined)
		return {
			refused:
				"baseline: not a part of a draft: it is the cases' current requests, drawn after the yes; name the cases with --cases tag:<tag>",
			next: PART_LINES.cases,
		};
	if (flags.cases !== undefined) {
		const cases = casesTyped(flags.cases, flags.test, flags.source);
		if ("refused" in cases) return cases;
		given.casesTyped = cases;
		typed.push("cases");
	}
	if (given.casesTyped) {
		const cases = casesRead(context, given.casesTyped);
		if ("refused" in cases) return cases;
		given.cases = cases;
	}
	if (flags.rubric !== undefined) {
		const rubric = rubricOf(text ?? "", readFile);
		if ("refused" in rubric)
			return { refused: `rubric refused: ${rubric.refused}` };
		given.rubric = rubric;
		typed.push("rubric");
	}
	if (flags.budget !== undefined) {
		const dollars = Number(flags.budget.replace(/^\$/, ""));
		if (!(dollars > 0)) return { refused: "budget: dollars above 0" };
		given.budget = dollars;
		typed.push("budget");
	}
	if (flags.involve !== undefined) {
		const involve = involveOf(flags.involve);
		if (!involve) return { refused: INVOLVE_FORM };
		given.involve = involve;
		typed.push("involve");
	}
	const wrongScript = scriptsError(
		context.records.project.recordsFolder,
		given.rubric?.checks,
	);
	if (wrongScript) return { refused: `rubric refused: ${wrongScript}` };
	const read = givenRead(context, {
		...given.given,
		...(flags.replies !== undefined ? { replies: flags.replies } : {}),
		...(flags.sources !== undefined ? { sources: flags.sources } : {}),
	});
	if ("refused" in read) return read;
	return {
		...given,
		...(read.replies || read.sources ? { given: read } : {}),
		typed,
	};
}

/** The reader and sources folder typed, each checked: the reader's file there, the folder by its real path. */
function givenRead(
	context: ExperimentContext,
	typed: { replies?: string; sources?: string },
): { replies?: string; sources?: string } | MandateRefusal {
	const folder = context.records.project.recordsFolder;
	if (typed.replies !== undefined && !isReader(folder, typed.replies))
		return {
			refused: `replies: no reader ${readerFileOf(folder, typed.replies)}: write it there, export default ({ reply, case }) => text`,
		};
	const sources =
		typed.sources === undefined
			? undefined
			: resolve(context.records.project.folder, typed.sources);
	if (sources && !(existsSync(sources) && statSync(sources).isDirectory()))
		return { refused: `sources: no folder ${sources}` };
	return {
		...(typed.replies ? { replies: typed.replies } : {}),
		...(sources ? { sources } : {}),
	};
}

/** `--replies <reader>` or `--sources <folder>` on a running experiment: kept for every compare after. */
export function givenKept(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	given: NonNullable<Mandate["given"]>,
): VerbAnswer {
	const mandate = {
		...experiment.mandate,
		given: { ...experiment.mandate.given, ...given },
	};
	context.records.experiments.update(experiment.id, { mandate });
	return {
		...experimentAnswer(
			context,
			experiment.id,
			`${experimentAddress(experiment.id)}: ${givenWords(mandate.given)}`,
			["gbench show '@exp'"],
		),
		acted: true,
	};
}

/** The reader and sources the experiment keeps, in one line: what every compare reads without flags. */
export function givenWords(given: Mandate["given"]): string | undefined {
	const parts = [
		...(given?.replies ? [`replies by reader ${given.replies}`] : []),
		...(given?.sources ? [`sources from ${given.sources}`] : []),
	];
	return parts.length
		? `${parts.join(", ")}: every compare reads them`
		: undefined;
}

/** A part typed as a flag says why in one line; a setup file's parts may say it in the file. */
function unsaidOf(
	given: SetupGiven,
	why: string | undefined,
): string | undefined {
	const unsaid = (given.typed ?? []).filter(
		(part) => !(given.whys[part] || why?.trim()),
	);
	return unsaid.length
		? `each part says why, in one line: --why '<why>' (${unsaid.map((part) => PART_WORDS[part]).join(", ")})`
		: undefined;
}

/** The parts a given setup names. */
const partsIn = (given: SetupGiven): SetupPart[] =>
	SETUP_PARTS.filter((part) => given[part] !== undefined);

/**
 * Parts set on a draft, each replacing the one before: one line a part, changed, unchanged or replaced. Each says why:
 * its own in the file, else `--why`.
 */
export function partsSet(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	given: SetupGiven,
	why: string | undefined,
	created = false,
	/** A whole setup: every part at once, no step order (the instance's own callers only). */
	whole = false,
): VerbAnswer {
	const parts = partsIn(given);
	const order = whole
		? undefined
		: stepOrderRefusal(context, experiment, parts);
	if (order) return order;
	const unsaid = unsaidOf(given, why);
	if (unsaid) return refusedWith(context, unsaid);
	const at = context.clock().toISOString();
	const { mandate } = experiment;
	// a draft from before drafts held every part its mandate named: kept as set, involvement among them
	const said = {
		...(mandate.parts ??
			Object.fromEntries(
				SETUP_PARTS.filter((part) => isSet(experiment, part)).map((part) => [
					part,
					"",
				]),
			)),
	};
	for (const part of parts) said[part] = given.whys[part] || why?.trim() || "";
	const before = experiment;
	const next: Mandate = {
		...mandate,
		// the baseline is the cases' current requests: their tag, never named apart
		...(given.cases
			? {
					cases: given.cases,
					...(given.cases.of ? { baseline: given.cases.of } : {}),
				}
			: {}),
		...(given.budget !== undefined ? { budget: given.budget } : {}),
		...(given.involve ? { involve: given.involve } : {}),
		...(given.read ? { read: given.read } : {}),
		...(given.peers ? { peers: given.peers } : {}),
		...(given.selfCheck === false ? { selfCheck: false as const } : {}),
		...(given.confirm ? { confirm: given.confirm } : {}),
		...(given.given ? { given: { ...mandate.given, ...given.given } } : {}),
		parts: said,
		...(parts.length ? { touched: parts.at(-1) } : {}),
		// a whole setup closes steps 1 to 3 at once, the start left open for the yes
		...(whole
			? {
					oks: WIZARD.filter((step) => step !== "start").map((step) => ({
						step,
						words: "",
						at,
					})),
				}
			: {}),
	};
	const rubrics =
		given.rubric &&
		!(
			experiment.rubrics[0] && isSameRubric(given.rubric, experiment.rubrics[0])
		)
			? [{ ...given.rubric, at, why: said.rubric }]
			: experiment.rubrics;
	context.records.experiments.update(experiment.id, {
		mandate: next,
		rubrics,
	});
	const now = context.records.experiments.get(
		experiment.id,
	) as ExperimentRecord;
	const kept = given.given ? givenWords(now.mandate.given) : undefined;
	const lines = [
		...parts.map((part) => {
			const was = partWords(before, part);
			const is = partWords(now, part) ?? "";
			const same =
				part === "rubric"
					? rubrics === experiment.rubrics && was !== undefined
					: was === is;
			return `${PART_WORDS[part]} ${was === undefined ? "set to" : same ? "unchanged:" : "replaced:"} ${is}`;
		}),
		...(kept ? [kept] : []),
	];
	const address = `${experimentAddress(experiment.id)} (draft)`;
	const head = created
		? [`${address} created: ${experiment.question}`, ...lines]
		: lines.length === 1
			? [`${address}: ${lines[0]}`]
			: [`${address}:`, ...lines.map((line) => `  ${line}`)];
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				...head,
				...warningsOf(now),
				missingLine(now),
				...(created || parts.includes("rubric") ? [foldersLine(context)] : []),
			].join("\n"),
			setupNexts(context, now),
		),
		acted: true,
	};
}

/** `gbench experiment "<question>" --cases tag:<tag>`: a draft created with its question and cases; one draft at a time. */
export function draftCreated(
	context: ExperimentContext,
	question: string,
	given: SetupGiven,
	why: string | undefined,
	whole = false,
): VerbAnswer {
	const held = context.records.experiments.draft();
	if (held)
		return refusedWith(
			context,
			`${experimentAddress(held.id)} is the draft, one at a time: fill it, or end it first`,
			"gbench show '@draft'",
		);
	// the draft is created with its cases: before them there is nothing to agree on
	if (!given.cases)
		return refusedWith(
			context,
			"a draft is created with its cases: their labs recorded first (outside the experiment), then named by tag",
			gbenchLine(
				...["experiment", question, "--cases", "tag:<tag>"],
				...["--test", "tag:<tag>", "--why", "<why>"],
			),
		);
	const later = partsIn(given).find((part) => stepOfPart(part) !== "cases");
	if (later && !whole)
		return refusedWith(
			context,
			`a draft is created with its cases, step 1, alone: ${stepName(stepOfPart(later))} once step 1 has the person's ok`,
			gbenchLine(
				...["experiment", question, "--cases", "tag:<tag>"],
				...["--test", "tag:<tag>", "--why", "<why>"],
			),
		);
	const unsaid = unsaidOf(given, why);
	if (unsaid) return refusedWith(context, unsaid);
	const id = context.records.experiments.open({
		question,
		mandate: emptyMandate(question),
	});
	return partsSet(
		context,
		context.records.experiments.get(id) as ExperimentRecord,
		given,
		why,
		true,
		whole,
	);
}

/**
 * A whole setup's steps closed at once (the instance's own callers only): with its yes, every step's ok those words; without,
 * steps 1 to 3, the start left open for the yes.
 */
export function wholeOksKept(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	words?: string,
): void {
	const at = context.clock().toISOString();
	context.records.experiments.update(experiment.id, {
		mandate: {
			...experiment.mandate,
			oks: WIZARD.filter((step) => words !== undefined || step !== "start").map(
				(step) => ({ step, words: words ?? "", at }),
			),
		},
	});
}

/** `--agreed '<their words>'` on a draft: running, once every part is set and none other runs. */
export function draftAgreed(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	words: string,
): VerbAnswer | undefined {
	const missing = missingOf(experiment);
	if (missing.length)
		return refusedWith(
			context,
			`${experimentAddress(experiment.id)} (draft) cannot be agreed yet, missing: ${missing.map((part) => PART_WORDS[part]).join(", ")}`,
			PART_LINES[missing[0] as SetupPart],
		);
	const running = context.records.experiments.current();
	if (running && running.state === "agreed")
		return refusedWith(
			context,
			`${experimentAddress(running.id)} is running: one at a time; end it first, the draft stays`,
			"gbench experiment --end",
		);
	const at = context.clock().toISOString();
	context.records.experiments.update(experiment.id, {
		rubrics: experiment.rubrics.map((rubric, n) =>
			n === experiment.rubrics.length - 1
				? { ...rubric, at, humanWords: words }
				: rubric,
		),
	});
	return undefined;
}

/** After the yes: what comes before any version, a line each. */
export function startLines(experiment: ExperimentRecord): string[] {
	if (experiment.mandate.parts === undefined) return [];
	const { baseline } = experiment.mandate;
	return experiment.mandate.selfCheck === false
		? [
				`the baseline, the cases' current requests (${baseline}): draw it first, then versions (self-check waived)`,
			]
		: [
				`before any version: the baseline drawn, the cases' current requests (${baseline}), ${BASELINE_TRIES} samples a case; then the self-check, the baseline against itself by fresh judges`,
			];
}

/** A part that only a draft sets, typed for a running experiment. */
export const draftOnly = (
	context: ExperimentContext,
	experiment: ExperimentRecord,
	parts: SetupPart[],
): VerbAnswer =>
	refusedWith(
		context,
		`${experimentAddress(experiment.id)} is running: ${parts.map((part) => PART_WORDS[part]).join(", ")} stay as agreed; set in a draft`,
		"gbench show '@exp'",
	);

/** A part typed for another step than the open one: one step at a time, each with the person's ok. */
function stepOrderRefusal(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	parts: SetupPart[],
): VerbAnswer | undefined {
	if (experiment.state !== "draft") return undefined;
	const open = openStepOf(experiment);
	const other = parts.map(stepOfPart).find((step) => step !== open);
	if (!other) return undefined;
	return WIZARD.indexOf(other) < WIZARD.indexOf(open)
		? refusedWith(
				context,
				`${stepName(other)} has the person's ok: reopen it first; the steps after keep their content and need a new ok`,
				gbenchLine("experiment", "--step", other),
			)
		: refusedWith(
				context,
				`${stepName(open)} is open: one step at a time, ${stepName(other)} once ${stepName(open)} has the person's ok`,
				setupNext(context, experiment),
			);
}

/** The ok's words kept on the draft's open step; the start's is the yes, given by `agreed`. */
export function stepOkKept(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	words: string,
): void {
	const step = openStepOf(experiment);
	const at = context.clock().toISOString();
	context.records.experiments.update(experiment.id, {
		mandate: {
			...experiment.mandate,
			oks: [...oksOf(experiment), { step, words, at }],
		},
	});
}

/** `--ok '<their words>'` on a step before the start: closed, the next one open; refused while the step is not set. */
export function stepOk(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	words: string,
): VerbAnswer | "start" {
	const step = openStepOf(experiment);
	if (!isStepSet(experiment, step))
		return refusedWith(
			context,
			`${stepName(step)} is not set yet: set it, show it to the person, then their ok`,
			setupNext(context, experiment),
		);
	if (step === "start") return "start";
	stepOkKept(context, experiment, words);
	const now = context.records.experiments.get(
		experiment.id,
	) as ExperimentRecord;
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`${experimentAddress(experiment.id)} (draft): ${stepName(step)} ok: "${words}"`,
				...warningsOf(now),
				stepLine(now),
			].join("\n"),
			setupNexts(context, now),
		),
		acted: true,
	};
}

/** `--step <name>`: a closed step open again; the steps after keep their content and need a new ok. */
export function stepReopened(
	context: ExperimentContext,
	experiment: ExperimentRecord,
	name: string,
): VerbAnswer {
	const step = WIZARD.find((each) => each === name && each !== "start");
	if (!step)
		return refusedWith(
			context,
			`--step cases|rubric|mandate: the step to open again (the start has no content, only the yes)`,
			setupNext(context, experiment),
		);
	const kept = oksOf(experiment).filter(
		(ok) => WIZARD.indexOf(ok.step) < WIZARD.indexOf(step),
	);
	const parts = SETUP_PARTS.filter((part) => stepOfPart(part) === step);
	context.records.experiments.update(experiment.id, {
		mandate: {
			...experiment.mandate,
			oks: kept,
			...(parts[0] ? { touched: parts[0] } : {}),
		},
	});
	const now = context.records.experiments.get(
		experiment.id,
	) as ExperimentRecord;
	const later = WIZARD.slice(WIZARD.indexOf(step) + 1).filter((each) =>
		oksOf(experiment).some((ok) => ok.step === each),
	);
	return {
		...experimentAnswer(
			context,
			experiment.id,
			[
				`${experimentAddress(experiment.id)} (draft): ${stepName(step)} open again${later.length ? `; ${later.join(", ")} ${later.length === 1 ? "keeps its content and needs" : "keep their content and need"} a new ok` : ""}`,
				stepLine(now),
			].join("\n"),
			setupNexts(context, now),
		),
		acted: true,
	};
}

/** `--setup` and a draft's `--agreed`, gone: one step at a time, the yes the start's ok. */
export function stepsOnly(
	context: ExperimentContext,
	experiment: ExperimentRecord | undefined,
	typed: "--setup" | "--agreed",
): VerbAnswer {
	const why =
		typed === "--setup"
			? "--setup is gone: a draft is set one step at a time (cases, rubric, mandate, start), each shown to the person on the page and closed by their ok"
			: "a draft's yes is the person's ok on step 4 start, once steps 1 to 3 have theirs: gbench experiment --ok '<their words>'";
	return refusedWith(
		context,
		experiment ? `${why}; ${stepLine(experiment)}` : why,
		experiment
			? setupNext(context, experiment)
			: gbenchLine(
					...["experiment", "<question>", "--cases", "tag:<tag>"],
					...["--test", "tag:<tag>", "--why", "<why>"],
				),
	);
}
