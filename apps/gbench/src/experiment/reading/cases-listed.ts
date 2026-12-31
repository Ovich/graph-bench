// The cases of an experiment: those its file lists, in that order, each with its run once it was given one. What `--cases`
// takes of them, and how they are counted, in one place.
import type {
	CaseRecorded,
	ListedCase,
	OverviewExperiment,
} from "@graph-bench/contracts";
import { CasesReading, casePlaceOf, casesRecorded } from "../../cases/reading";
import { plural } from "../../lib/plural";
import type {
	CaseRecord,
	ExperimentRecord,
	RecordsReader,
} from "../../records/reader";
import { VersionsReading } from "../../versions/reading";
import { originalIn, runAddressOf, stepText } from "./experiment-state";
import { shortList } from "./short-list";
import { Stopped } from "./stopped";
import {
	casesAskedOf,
	casesDrawn,
	casesOfVersions,
	casesUsed,
	confirmingOn,
} from "./waves";

/** A count of all, `all`, or names. */
export type CasesTyped = number | "all" | readonly string[];

export const CASES_FORM =
	"--cases <n> | <name>,<name> | all: how many in all, or which";

/** The list, what fills each case, and what goes on without a run. */
export const LIST_LINE = "gbench case";

/** What is typed after `--cases`; none where it says nothing that can be read. */
export function casesTyped(typed: string): CasesTyped | undefined {
	const text = typed.trim();
	if (text === "all") return text;
	if (/^\d+$/.test(text)) return Number(text) || undefined;
	const words = text
		.split(",")
		.map((each) => each.trim())
		.filter(Boolean);
	return words.length ? words : undefined;
}

/** A case of the list, with where its run was recorded. */
export interface CaseInList extends ListedCase {
	recorded?: CaseRecorded;
}

/** Every case of the list, in its order, with a run or not. */
export function casesListed(
	records: RecordsReader,
	{ n, setup }: ExperimentRecord,
): CaseInList[] {
	const listed = records.keptUntilChanged(
		`cases listed of exp:${n}`,
		() => {
			const { cases } = setup.file.read;
			const filled = new Map(
				CasesReading.named(records, n, Object.keys(cases)).map((each) => [
					each.name,
					each,
				]),
			);
			return Object.entries(cases).map(([name, { shows }]) => {
				const found = filled.get(name);
				return {
					case: name,
					...(shows ? { shows } : {}),
					...(found
						? { run: runAddressOf(found), place: casePlaceOf(found) }
						: {}),
				};
			});
		},
		"experiments",
	);
	// beside what is kept: a run may come, go, or be written since
	const places = casesRecorded(
		records,
		listed.flatMap(({ place }) => place ?? []),
	);
	return listed.map(({ place: _, ...each }): CaseInList => {
		const recorded = places.get(each.case);
		return {
			...each,
			...(recorded ? { opens: recorded.opens, recorded } : {}),
		};
	});
}

/** What the thread of each case opens with, by its place in the list; none where its run is not there yet. */
export const openingsOf = (
	records: RecordsReader,
	experiment: ExperimentRecord,
): (string | undefined)[] =>
	casesListed(records, experiment).map(({ opens }) => opens);

/** Those with a run. */
export const casesSoFar = (
	records: RecordsReader,
	experiment: ExperimentRecord,
): CaseInList[] => casesListed(records, experiment).filter(({ run }) => run);

/** The list as the overview gives it, counted: those a version was asked to run on, of those with a run. */
export function casesShown(
	records: RecordsReader,
	experiment: ExperimentRecord,
): Pick<OverviewExperiment, "cases" | "recorded" | "everyCase"> {
	const listed = casesListed(records, experiment);
	const used = new Set(casesUsed(experiment.setup));
	const filled = listed.filter(({ run }) => run);
	return {
		cases: filled.filter((each) => used.has(each.case)).length,
		recorded: filled.length,
		everyCase: listed.map(({ recorded: _, ...each }) => each),
	};
}

/** The cases a line chooses from, in the order a count takes them. */
export interface CasesThere {
	/** Those with a run. */
	order: string[];
	/** Those without one yet. */
	left: string[];
	/** The graph, or its step. */
	of: string;
}

/**
 * Every case a line can take now: those its version was asked first, then those another was, so that every version meets
 * the same ones, then the others, as the list has them.
 */
export function casesThere(
	records: RecordsReader,
	experiment: ExperimentRecord,
	version?: string,
): CasesThere {
	const { setup } = experiment;
	const listed = casesListed(records, experiment);
	const filled = new Set(
		listed.flatMap((each) => (each.run ? [each.case] : [])),
	);
	const met = [
		...(version === undefined ? [] : casesAskedOf(setup, version)),
		...casesDrawn(setup),
	].filter((name) => filled.has(name));
	return {
		order: [...new Set([...met, ...filled])],
		left: listed.flatMap((each) => (each.run ? [] : [each.case])),
		of: stepText(setup.file.read.workOn),
	};
}

/** The cases that can confirm a version: those it is confirmed on already, then those no version ran on: the original is none. */
export function casesUnmet(
	records: RecordsReader,
	experiment: ExperimentRecord,
	version: string,
): CasesThere {
	const { n, setup } = experiment;
	const there = casesThere(records, experiment);
	const first = [...confirmingOn(setup, version).keys()];
	const met = new Set([
		...casesOfVersions(setup),
		...records.experiments
			.held(n)
			.filter((each) => each.version !== originalIn(records, experiment))
			.map(({ caseName }) => caseName),
	]);
	return {
		...there,
		order: [
			...new Set([...first, ...there.order.filter((name) => !met.has(name))]),
		],
	};
}

/** `no run yet: long-document, empty-order`; none where every case has its own. */
export const noRunText = ({
	left,
}: Pick<CasesThere, "left">): string | undefined =>
	left.length ? `no run yet: ${shortList(left)}` : undefined;

/** `6 of 7 cases have their run`; `7 cases` once all do. */
export function listText({
	order,
	left,
}: Pick<CasesThere, "order" | "left">): string {
	const of = order.length + left.length;
	if (!of) return "no case in its list";
	return left.length
		? `${order.length} of ${plural(of, "case")} ${order.length === 1 ? "has its" : "have their"} run`
		: plural(of, "case");
}

/** `6 cases`; `9 cases, counted as 2` where some are of one thread, or have the same input (runs-cases-waves#D41). */
export const casesCountedText = (
	records: RecordsReader,
	experiment: number,
	names: readonly string[],
	/** Which cases, in the words that follow them. */
	which = "",
): string => {
	const { count, threads } = CasesReading.countedOf(
		CasesReading.named(records, experiment, names),
	);
	return `${plural(count, "case")}${which}${threads < count ? `, counted as ${threads}` : ""}`;
};

/** `3 of 8 ran on 5f2de22a, not on the original's 9b81f20`; none where all did on it, or nobody knows. */
export function ranElsewhereText(
	records: RecordsReader,
	{ setup }: ExperimentRecord,
	cases: readonly CaseRecord[],
): string | undefined {
	const elsewhere = cases.flatMap(({ graph, sourceRun }) => {
		const { commit } =
			records.runs.factsOf({ graphId: graph, name: sourceRun }) ?? {};
		// what was not committed there is not told apart: the experiment's own file is such a change
		const [sha] = /^[0-9a-f]{7,40}/.exec(commit ?? "") ?? [];
		return sha && !VersionsReading.isSameCommit(sha, setup.original)
			? [sha.slice(0, 7)]
			: [];
	});
	return elsewhere.length
		? `${elsewhere.length} of ${cases.length} ${elsewhere.length === 1 ? "has its" : "have their"} run on ${[...new Set(elsewhere)].join(", ")}, not on the original's ${setup.original.slice(0, 7)}`
		: undefined;
}

/** The cases typed: a count takes the first ones of the order, a name exactly its own. */
export function casesPicked(there: CasesThere, typed: CasesTyped): string[] {
	const { order, left, of } = there;
	if (typed === "all") return order;
	if (typeof typed === "number") return order.slice(0, typed);
	const unfilled = typed.filter((name) => left.includes(name));
	if (unfilled.length)
		throw new Stopped(`no run yet: ${unfilled.join(", ")}`, [LIST_LINE]);
	const unknown = typed.filter((name) => !order.includes(name));
	if (unknown.length)
		throw new Stopped(
			`no case ${unknown.join(", ")} of ${of} in the list: ${shortList(order) || "none has its run"}`,
			[LIST_LINE],
		);
	return [...new Set(typed)];
}
