// What an experiment came to, told: in the answer of `finish`, and as a page beside the experiment's file, for the person and
// for whoever finds the branch later. What the agent decided is told by where the file's lines stand.
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ComparisonState, ExperimentFile } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { moneyText } from "../lib/money-text";
import {
	type ComparisonRecord,
	type ExperimentRecord,
	type Records,
	versionNumbersOf,
} from "../records";
import {
	comparisonsOf,
	experimentAddress,
	originalIn,
	stateOf,
	stepText,
} from "./experiment-state";
import { questionsOf } from "./final-step";
import { type Finished, worseEverywhere } from "./finished";
import {
	labelled,
	leftText,
	line,
	questionLine,
	rightLines,
	sureLines,
	type VersionVerdict,
	versionLine,
} from "./verdict";

/** Beside the file: `experiment.yaml` → `experiment.report.md`. */
export const reportBeside = (path: string): string =>
	path.replace(/\.[^.\\/]+$/, "").concat(".report.md");

/** A file kept relative is the project's, never the
 * working folder's (a seeded experiment's). */
export const reportPathOf = (
	{ project }: Pick<Records, "project">,
	{ setup }: ExperimentRecord,
): string => reportBeside(resolve(project.folder, setup.file.path));

/** `the person: see, work_on · the agent: cases, says when`. */
function decidedText({ by }: ExperimentFile): string {
	const of = (who: "person" | "agent") =>
		Object.keys(by).filter((each) => by[each] === who);
	return (["person", "agent"] as const)
		.flatMap((who) =>
			of(who).length ? [`the ${who}: ${of(who).join(", ")}`] : [],
		)
		.join(" · ");
}

/** How much was asked of the cases that confirm it, and why more than the first time. */
function lookText({
	look,
	lookedIn = [],
	confidence,
	rubric,
}: ComparisonState): string[] {
	if (look === undefined) return [];
	// T72: what the share asked means, in words
	const asked = `a result counts only when it is ${Number((confidence * 100).toFixed(1))} % sure`;
	return [
		look === 1
			? `the first look at these conversations: ${asked}`
			: `look ${look} at these conversations${lookedIn.length ? `, ${lookedIn.map(experimentAddress).join(", ")} among them` : ""}: ${asked}, more than at the first, so that looking again cannot make one by chance${rubric > 1 ? "; the questions changed on the way" : ""}`,
	];
}

const outcomeOf = ({ isConfirmed, why, on }: Finished) =>
	`${isConfirmed ? "confirmed" : "not confirmed"} on ${on} · ${why}`;

const firstText = ({ first }: Finished): string | undefined =>
	first &&
	`${first.isConfirmed ? "confirmed" : "not confirmed"} under the questions first asked · ${first.why}`;

/** Whether it is confirmed, on what, and why; by the questions first asked too, where they say otherwise. */
export const outcomeLines = (finished: Finished): string[] => {
	const first = firstText(finished);
	return [`  ${outcomeOf(finished)}`, ...(first ? [line("but", first)] : [])];
};

const askedLines = (
	label: string,
	{ questions, beside }: VersionVerdict,
	isFinal?: boolean,
) =>
	labelled(
		label,
		questions.filter(
			(each) => isFinal === undefined || Boolean(each.isFinal) === isFinal,
		),
		(each) => questionLine(each, beside, true),
	);

const finalStepLines = (held: VersionVerdict) =>
	askedLines("final step", held, true);
const newCasesLines = (held: VersionVerdict) =>
	askedLines("new cases", held, false);

/** What it is judged against on what confirms it and on the cases worked on, where the two differ: their words don't compare. */
const referencesApart = ({ held, workedOn }: Finished) =>
	held && held.against !== workedOn.against
		? { held: held.against, workedOn: workedOn.against }
		: undefined;

const referencesLines = (finished: Finished): string[] => {
	const apart = referencesApart(finished);
	return apart
		? [
				line(
					"against",
					`${apart.held} on the new cases, ${apart.workedOn} on those worked on`,
				),
			]
		: [];
};

/** Each question on what confirms it, the final step's first, under what it is judged against there where that differs. */
export const heldLines = (finished: Finished): string[] => {
	const { held } = finished;
	return held
		? [
				...referencesLines(finished),
				...finalStepLines(held),
				...newCasesLines(held),
			]
		: [];
};

/** A version's verdict on what confirms it, the final step first; what it was on the cases worked on, beside. */
export function finishedLines(
	records: Records,
	experiment: ExperimentRecord,
	finished: Finished,
): string[] {
	const { version, what, held, workedOn, worse } = finished;
	const { cost, goodEnough, finalUse } = workedOn;
	const identicalIn = ({ identical }: VersionVerdict) =>
		labelled("", identical, (each) => each);
	const record = held && records.comparisons.get(held.comparison);
	const first = firstText(finished);
	return [
		[version, what, outcomeOf(finished)].filter(Boolean).join(" · "),
		...(first ? [line("but", first)] : []),
		...referencesLines(finished),
		...(held ? finalStepLines(held) : []),
		...(finalUse
			? [
					line(
						held?.questions.some(({ isFinal }) => isFinal) ? "" : "final step",
						finalUse.text,
					),
				]
			: []),
		...(held
			? [
					...newCasesLines(held),
					...identicalIn(held),
					...rightLines(records, held),
				]
			: []),
		...askedLines("worked on", workedOn),
		...identicalIn(workedOn),
		...labelled("reads worse", worse, (each) => each),
		...(record ? sureOf(records, record) : []),
		...(goodEnough ? [line("good enough", goodEnough)] : []),
		line("decided by", decidedText(experiment.setup.file.read)),
		line("cost", `${moneyText(cost)} · ${leftText(records)}`),
	];
}

function sureOf(records: Records, record: ComparisonRecord): string[] {
	const state = Compare.stateOf(records, record.n) as ComparisonState;
	return [
		...lookText(state).map((each) => line("how sure", each)),
		...sureLines(records, record, state, false).map((each) =>
			state.look === undefined
				? each
				: line("", each.slice(line("", "").length)),
		),
	];
}

/** What an experiment taught, with no version confirmed. */
export function learntLines(
	records: Records,
	experiment: ExperimentRecord,
): string[] {
	const { read } = experiment.setup.file;
	const state = stateOf(records, experiment);
	const original = originalIn(records, experiment);
	const versions = experiment.setup.versions.filter(
		(name) => name !== original,
	);
	const comparisons = versions
		.flatMap((name) => comparisonsOf(records, experiment, name))
		.map(({ n }) => Compare.stateOf(records, n));
	const isEverBetter = (name: string) =>
		comparisons.some((each) =>
			each?.verdicts.some(
				({ reading, standing }) => reading === name && standing === "better",
			),
		);
	const never = questionsOf(read)
		.filter(({ guardrail, name }) => !guardrail && !isEverBetter(name))
		.map(({ name }) => name);
	return [
		`${experimentAddress(experiment.n)} ended: ${read.see}`,
		`  no version was confirmed${experiment.setup.rubrics && experiment.setup.rubrics.length > 1 ? " by the questions in force" : ""}`,
		...versions.map((name) => versionLine(records, experiment, name)),
		...(versions.length && never.length
			? [line("never won", never.join(", "))]
			: []),
		...labelled(
			"reads worse",
			worseEverywhere(records, experiment),
			(each) => each,
		),
		...(read.disputed.length
			? [line("disputed", read.disputed.join(", "))]
			: []),
		line("decided by", decidedText(read)),
		line("cost", `${moneyText(state.spent)} · ${leftText(records)}`),
	];
}

const cell = (text: string) => text.replaceAll("|", "\\|");
const row = (...cells: string[]) => `| ${cells.map(cell).join(" | ")} |`;

/** One question over both sets of cases. */
function questionRows(
	{ setup }: ExperimentRecord,
	{ held, workedOn }: Finished,
): string[] {
	const saysIn = (verdict: VersionVerdict | undefined, name: string) => {
		const found = verdict?.questions.find((each) => each.name === name);
		return found
			? [found.says && `**${found.says}**`, found.text]
					.filter(Boolean)
					.join(" · ")
			: "not asked";
	};
	return questionsOf(setup.file.read).map(({ name, asks, guardrail }) => {
		const isFinal = workedOn.questions.find(
			(each) => each.name === name,
		)?.isFinal;
		return row(
			`${name}${isFinal ? ", at the final step" : ""}${guardrail ? ", must not worsen" : ""}`,
			asks,
			saysIn(workedOn, name),
			saysIn(held, name),
		);
	});
}

/** The page: what was asked for, what came of it, what speaks against it, and who decided what. */
function reportText(
	records: Records,
	experiment: ExperimentRecord,
	finished: Finished | undefined,
): string {
	const { read } = experiment.setup.file;
	const original = originalIn(records, experiment);
	const from = experiment.setup.original.slice(0, 7);
	const list = (title: string, them: readonly string[]) =>
		them.length
			? [`## ${title}`, "", ...them.map((each) => `- ${each.trim()}`), ""]
			: [];
	const spent = `${moneyText(stateOf(records, experiment).spent)} spent on replays · ${leftText(records)}`;
	if (!finished) {
		const [, ...lines] = learntLines(records, experiment);
		return [
			`# ${experimentAddress(experiment.n)} · ${read.see}`,
			"",
			`${experimentAddress(experiment.n)}, worked on ${stepText(read.workOn)}, measured from \`${from}\`.`,
			"",
			...lines.map((each) => `- ${each.trim().replace(/ {2,}/, ": ")}`),
			"",
		].join("\n");
	}
	const { version, what, held, worse } = finished;
	const first = firstText(finished);
	const references = referencesApart(finished);
	const record = held && records.comparisons.get(held.comparison);
	return [
		`# ${experimentAddress(experiment.n)} · ${read.see}`,
		"",
		`**${version}${what ? `, ${what}` : ""}: ${outcomeOf(finished)}.**`,
		"",
		...(first ? [`**${first}.**`, ""] : []),
		`Worked on ${stepText(read.workOn)}, measured from \`${from}\`; the version is \`${records.versions.get(version)?.commit.slice(0, 7) ?? ""}\` on ${records.versions.get(version)?.ref ?? ""}.`,
		"",
		row(
			"question",
			"asked",
			`on the cases worked on${references ? `, against ${references.workedOn}` : ""}`,
			`on ${finished.on}${references ? `, against ${references.held}` : ""}`,
		),
		row("---", "---", "---", "---"),
		...questionRows(experiment, finished),
		"",
		...list("What speaks against it", [
			...worse,
			...finished.workedOn.identical,
			...(finished.workedOn.finalUse
				? [`final step: ${finished.workedOn.finalUse.text}`]
				: []),
		]),
		...list(
			"How sure",
			record
				? sureOf(records, record).map((each) => each.replace("how sure", ""))
				: [],
		),
		...list(
			"Every version",
			experiment.setup.versions
				.filter((name) => name !== original)
				.map((name) => versionLine(records, experiment, name)),
		),
		...list("Who decided", decidedText(read).split(" · ")),
		...(read.disputed.length
			? [`Disputed cases: ${read.disputed.join(", ")}.`, ""]
			: []),
		`${spent}.`,
		"",
	].join("\n");
}

export function writeReport(
	records: Records,
	experiment: ExperimentRecord,
	finished: Finished | undefined,
): string {
	const path = reportPathOf(records, experiment);
	// T16: the versions as `show` and the page name them, in the experiment's own numbering
	const { shown } = versionNumbersOf(records, experiment);
	writeFileSync(path, shown(reportText(records, experiment, finished)));
	return path;
}
