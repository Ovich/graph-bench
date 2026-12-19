// The rubrics an experiment was judged by: each with its number, its date, who asked for it and the person's words, none
// ever overwritten; and what a comparison's rubric leaves to judge again. A comparison names its rubric by number.
import {
	changesTextOf,
	type ExperimentState,
	type HeldRubric,
	type Rubric,
	type RubricChange,
	type RubricCriterion,
	rubricAskedBy,
} from "@graph-bench/contracts";
import type { ExperimentRecord, ExperimentSetup, Records } from "../records";

const nodesText = (nodes: string[] | "*"): string =>
	nodes === "*" ? "all" : nodes.join(", ");

/** A criterion in one line: its question, its grader, what it reads, its bar, its guardrail. */
export const criterionText = (each: RubricCriterion): string =>
	`${each.asks} (${each.grader}${each.check ? ` ${each.check}` : ""}, nodes ${nodesText(each.nodes)}${each.scale ? ", 1-5 anchored" : ""}${each.threshold ? `, bar ${each.threshold.min ? `${each.threshold.min}+ on ` : ""}${Math.round(each.threshold.share * 100)}%` : ""}${each.guardrail ? `, guardrail on ${nodesText(each.guardrail)}` : ""})`;

const linesOf = ({ criteria, judge }: Rubric): Map<string, string> =>
	new Map([
		...criteria.map((each): [string, string] => [
			each.name,
			[criterionText(each), each.scale?.join(" / "), each.brief]
				.filter(Boolean)
				.join(" · "),
		]),
		...(judge ? [["judge brief", judge.text] as [string, string]] : []),
	]);

/** What one rubric changes against the one before it, by the criteria's names. */
export function rubricChangesOf(
	before: Rubric | undefined,
	now: Rubric,
): RubricChange[] {
	if (!before) return [];
	const [was, is] = [linesOf(before), linesOf(now)];
	return [...new Set([...is.keys(), ...was.keys()])].flatMap((name) => {
		const change = { before: was.get(name), now: is.get(name) };
		if (change.before === change.now) return [];
		const what = !change.before ? "added" : change.now ? "reworded" : "dropped";
		return [{ name, what, ...change }];
	});
}

/** Every rubric that held, the one in force last; the first with the person's words on the wizard's step. */
export function rubricsOf({
	rubrics,
	rubric,
	oks,
}: ExperimentSetup): HeldRubric[] {
	const words = oks.find(({ step }) => step === "rubric")?.words;
	return (rubrics ?? (rubric ? [{ ...rubric, words }] : [])).map(
		(each, at, all) => ({
			...each,
			n: at + 1,
			changes: rubricChangesOf(all[at - 1], each),
		}),
	);
}

/** Those the person turned down, each against the one that stayed. */
export const turnedDownOf = (setup: ExperimentSetup): HeldRubric[] =>
	(setup.turnedDown ?? []).map(({ rubric, words, at, held }) => ({
		...rubric,
		n: held,
		at,
		words,
		proposed: rubric.at,
		changes: rubricChangesOf(rubricsOf(setup)[held - 1], rubric),
	}));

/** The rubric proposed, as it would be numbered; nothing changes before the person's yes. */
export const proposalOf = (setup: ExperimentSetup): HeldRubric | undefined =>
	setup.proposal && {
		...setup.proposal,
		n: rubricsOf(setup).length + 1,
		changes: rubricChangesOf(setup.rubric, setup.proposal),
	};

/**
 * The versions still in play that no comparison under the rubric in force has judged against the original; the original
 * itself while its self-check never read an LLM's criterion as it is worded now.
 */
export function toJudgeAgainOf(
	records: Records,
	{ n, setup }: ExperimentRecord,
): string[] {
	const held = rubricsOf(setup);
	const now = held.at(-1);
	if (!now || held.length < 2) return [];
	const isOriginal = (name: string) => records.versions.get(name)?.original;
	const of = records.comparisons
		.of(n)
		.filter((each) => !each.setup.set && isOriginal(each.setup.a));
	const byLlm = (name: string) =>
		now.criteria.find((each) => each.name === name)?.grader !== "programmatic";
	const isSteady = (rubric = 1) =>
		rubricChangesOf(held[rubric - 1], now).every(
			({ name, what }) => what === "dropped" || !byLlm(name),
		);
	const decisions = records.decisions.of(n);
	return (setup.versions ?? []).filter((name) => {
		const its = of.filter((each) => each.setup.b === name);
		const isJudged = its.some(({ setup: { rubric } }) =>
			isOriginal(name) ? isSteady(rubric) : rubric === now.n,
		);
		const last = decisions.findLast((each) => each.version === name);
		return its.length > 0 && last?.kind !== "drop" && !isJudged;
	});
}

const minuteOf = (at: string) =>
	new Date(at).toLocaleString("sv-SE").slice(0, 16);

/** What a rubric turned down would have changed, the person's no and why it was proposed. */
const turnedDownLines = (each: HeldRubric): string[] => [
	`turned down · ${minuteOf(each.at)} · proposed by the agent ${minuteOf(each.proposed ?? each.at)}`,
	`  “${each.words}”`,
	...(each.why ? [`  why: ${each.why}`] : []),
	...each.changes.map(
		({ name, what, before, now }) =>
			`  ${what} ${name}: ${[before, now].filter(Boolean).join(" → ")}`,
	),
];

/**
 * `show exp:<n> --rubrics`: each rubric whole, whose, why, what it changed and what it judged, then those turned down while
 * it held; one proposed last.
 */
export const rubricLines = (
	{ rubrics, proposal, turnedDown = [] }: ExperimentState,
	judgedBy: (n: number) => string,
): string[] =>
	[...rubrics, ...(proposal ? [proposal] : [])].flatMap((each) => [
		`rubric ${each.n} · ${minuteOf(each.at)} · ${rubricAskedBy(each)}`,
		...[
			each.words && `“${each.words}”`,
			each.why && `why: ${each.why}`,
			each.changes.length && `changes: ${changesTextOf(each.changes)}`,
			...each.criteria.map((held) => `${held.name}: ${criterionText(held)}`),
			judgedBy(each.n) && `judged: ${judgedBy(each.n)}`,
		]
			.filter(Boolean)
			.map((line) => `  ${line}`),
		...turnedDown
			.filter(({ n }) => n === each.n && each !== proposal)
			.flatMap(turnedDownLines),
	]);
