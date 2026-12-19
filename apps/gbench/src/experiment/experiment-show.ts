// An experiment in words (node-replay §3): `show '@exp'` and every wizard answer as the agent reads them, `--md` as the
// person reads them in the chat; and the one `next:` line of where it stands.
import {
	casesText,
	changesTextOf,
	type ExperimentState,
	type TaggedCases,
	tooFewText,
	WIZARD_STEPS,
	type WizardStep,
} from "@graph-bench/contracts";
import { addVersionLines } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import { plural } from "../lib/plural";
import { scriptFolderLines } from "../records";
import { criterionText } from "./rubric-history";

/** How each step is set, as a `next:` line shows it; the start has nothing to set, only the yes. */
const SET_LINES: Record<Exclude<WizardStep, "start">, string> = {
	cases: "gbench experiment --cases <tag> [--test <tag>]",
	versions: "gbench version pin <ref>",
	rubric: "gbench experiment --rubric <file|->",
	mandate: "gbench experiment --budget <dollars> --why '<why>'",
};

/** What the agent says to the person before their ok on a step. */
const ASKS: Record<WizardStep, string> = {
	cases: "are these the cases to replay?",
	versions: "are these the versions to compare?",
	rubric: "is this what good means?",
	mandate: "is this the budget?",
	start: "start it?",
};

export function nextLinesOf(state: ExperimentState): string[] {
	if (state.phase === "ended") return ["gbench experiment --list"];
	if (state.phase === "paused") return ["gbench experiment --continue"];
	if (state.phase === "waiting for the human")
		return ["gbench human --answer '<their words>'"];
	if (state.open) {
		const step = state.steps.find((each) => each.step === state.open);
		return step?.set || state.open === "start"
			? [okLineOf(state.address)]
			: [SET_LINES[state.open as Exclude<WizardStep, "start">]];
	}
	if (state.proposal)
		return [
			okLineOf(state.address),
			"gbench experiment --rubric keep --ok '<their words>'",
		];
	if (state.toJudgeAgain.length)
		return state.toJudgeAgain.map(
			(each) => `gbench compare original ${each} --again`,
		);
	if (state.phase === "budget reached")
		return ["gbench experiment --budget <dollars> --why '<their words>'"];
	const tag = state.cases?.tuning.tag ?? "<tag>";
	const versions = liveVersionsOf(state);
	const isSampled = state.samples.own + state.samples.reused > 0;
	if (isSampled && versions.length === 1) return addVersionLines(tag);
	return [
		`gbench resend --tag ${tag} --versions ${versions.join(",")} --n 3${isSampled ? " --missing" : ""} --dry`,
	];
}

/** NEW-22: the experiment's versions a line may offer: those whose worktree is there. */
export const liveVersionsOf = (state: Pick<ExperimentState, "versions">) =>
	(state.versions ?? [])
		.filter((each) => !each.missing)
		.map((each) => each.name);

/** The person's ok on the open step, in their words (SH-3). */
export const okLineOf = (address: string): string =>
	`gbench experiment ${address} --ok '<their words>'`;

export const setLineOf = (step: Exclude<WizardStep, "start">): string =>
	SET_LINES[step];

/** One line a step: `2 versions  ok` / `open: <what is set>` / `-`. */
function stepLines(state: ExperimentState): string[] {
	return state.steps.map(({ step, set, ok }) => {
		const n = WIZARD_STEPS.indexOf(step) + 1;
		const mark = ok
			? "ok"
			: step === state.open
				? set
					? `open, set: ask the person "${ASKS[step]}"`
					: "open, not set"
				: "-";
		return `  ${n} ${step.padEnd(8)} ${mark}`;
	});
}

const taggedText = ({ tag, count, threads }: TaggedCases) =>
	`${tag} (${casesText(count, threads)})`;

/** What a verdict needs, said before anything is spent. */
const neededText = ({
	tuning,
	test,
}: NonNullable<ExperimentState["cases"]>): string =>
	`a verdict needs cases from ${tuning.needed} threads${test ? `, on the test cases ${test.needed} and one more at each later look` : ""}`;

/** What these cases cannot do, said while they can still be changed: after the start they are fixed. */
function caseWarnings({
	tuning,
	test,
	inBoth,
}: NonNullable<ExperimentState["cases"]>): string[] {
	const of = ({ tag, count, threads, needed }: TaggedCases, lost: string) => {
		const few = tooFewText(count, threads, needed);
		if (few) return [`⚠ ${tag}: ${few}; until then ${lost}`];
		return threads < count
			? [
					`⚠ ${tag}: ${casesText(count, threads)}: cases of one thread, or of one input, count as one`,
				]
			: [];
	};
	return [
		...of(tuning, "every criterion reads too few cases"),
		...(test ? of(test, "no keep can be confirmed") : []),
		...(inBoth
			? [
					`⚠ ${plural(inBoth, "thread")} ${inBoth === 1 ? "gives" : "give"} cases to both tags: what is tuned on is no test`,
				]
			: []),
	];
}

function partLines(state: ExperimentState, bullet: string): string[] {
	const { cases, versions, rubric, mandate } = state;
	return [
		...(cases
			? [
					`${bullet}cases: ${taggedText(cases.tuning)}${cases.test ? ` · test ${taggedText(cases.test)}, kept apart` : ""} · ${neededText(cases)}`,
					...(state.phase === "draft"
						? caseWarnings(cases).map((each) => `${bullet}${each}`)
						: []),
				]
			: []),
		...(versions
			? [
					`${bullet}versions: ${versions.map((each) => `${each.name} ${each.commit.slice(0, 7)}${each.original ? " (pinned original)" : ""}`).join(", ")}${state.droppedVersions ? ` · left out, dropped before: ${state.droppedVersions.join(", ")}` : ""}`,
				]
			: []),
		...(rubric
			? [
					`${bullet}rubric${state.rubrics.length > 1 ? ` ${state.rubrics.length}` : ""}: ${rubric.criteria.length} ${rubric.criteria.length === 1 ? "criterion" : "criteria"}${rubric.judge ? ` · judge brief ${rubric.judge.name}` : ""}`,
					...rubric.criteria.map(
						(each) => `${bullet}  ${each.name}: ${criterionText(each)}`,
					),
				]
			: []),
		...(state.proposal
			? [
					`${bullet}rubric ${state.proposal.n} proposed, waits for the person: ${changesTextOf(state.proposal.changes)}${state.proposal.why ? `, ${state.proposal.why}` : ""}`,
				]
			: []),
		...(mandate
			? [
					`${bullet}mandate: ${moneyText(mandate.budget)} budget${mandate.why ? `, ${mandate.why}` : ""}`,
				]
			: []),
		...(state.perVersion === undefined
			? []
			: [
					`${bullet}est. ${moneyText(state.perVersion)} a version, 3 samples a case`,
				]),
		`${bullet}spent ${moneyText(state.spent)}${mandate ? ` of ${moneyText(mandate.budget)}` : ""} · ${plural(state.samples.own, "sample")} replayed${state.samples.reused ? `, ${state.samples.reused} reused` : ""}`,
		...state.asks.map(
			(each) =>
				`${bullet}asked: ${each.question}${each.answer ? ` · answered: "${each.answer}"` : " · waiting for the person"}`,
		),
		...state.keeps.map(
			(each) =>
				`${bullet}keep ${each.version}: ${each.state === "confirmed" ? `kept, confirmed on ${each.onTuning ? "the tuning cases" : "the test set"}` : each.state}${each.found ? ` (${each.found})` : ""} · ${each.reason}${each.words ? ` · kept against its comparison in the person's words: “${each.words}”` : ""}`,
		),
	];
}

/** As the agent reads it: the head, its parts, the steps while a draft; a draft names where its readers and checks go. */
export function stateText(
	state: ExperimentState,
	recordsFolder?: string,
): string {
	const isDraft = state.phase === "draft";
	return [
		`${state.address} ${state.phase} · "${state.question}"`,
		...(state.why ? [`  why: ${state.why}`] : []),
		...partLines(state, "  "),
		...(isDraft ? ["  steps:", ...stepLines(state)] : []),
		...(isDraft && recordsFolder
			? scriptFolderLines(recordsFolder).map((line) => `  ${line}`)
			: []),
	].join("\n");
}

/** `--md`: the same as plain markdown, to paste into the chat unchanged. */
export function stateMarkdown(state: ExperimentState): string {
	return [
		`### ${state.address} · ${state.phase}`,
		"",
		`**${state.question}**${state.why ? ` (${state.why})` : ""}`,
		"",
		...partLines(state, "- "),
		...(state.phase === "draft"
			? [
					"",
					"| step | |",
					"|---|---|",
					...stepLines(state).map((line) => {
						const [, , step, ...rest] = line.split(/\s+/);
						return `| ${step} | ${rest.join(" ")} |`;
					}),
				]
			: []),
	].join("\n");
}
