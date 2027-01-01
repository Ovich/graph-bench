// A version's cases as the page lists them, in text: a line a case, a column a criterion, a sign a replay; those lost
// first, as an agent opens what stands on top. Under it a reason for what was lost, in its judge's own words.
import {
	type CriterionVerdict,
	caseDeltaWordsOf,
	type PairJudgement,
	type PairReadingSummary,
	type PairRow,
	pairWentOf,
	questionsInBands,
	reasonWithLetters,
} from "@graph-bench/contracts";
import {
	answersByPair,
	behindWords,
	Compare,
	caseSummariesOf,
	pairRowsOf,
} from "../compare";
import { gbenchLine } from "../lib/command-lines";
import { plural } from "../lib/plural";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { finalStepOf } from "./reading/final-step";
import { asListed } from "./reading/waves";

const WHY_LOST_MOST = 8;
/** Of them, the main criterion's own, however many others were lost. */
const WHY_LOST_MAIN = 4;
const WHY_LONG = 160;
const SHOWS_LONG = 50;

const cut = (text: string, most: number) =>
	text.length > most ? `${text.slice(0, most)}…` : text;

const wordOf = (
	value: number | undefined,
	grader: PairReadingSummary["grader"],
) => {
	if (value === undefined) return "–";
	if (grader === "single") return String(Math.round(value * 10) / 10);
	const [yes, no] = grader === "yes or no" ? ["Y", "N"] : ["✓", "✕"];
	return value === 1 ? yes : value === 0 ? no : `${Math.round(value * 100)}%`;
};

/** `↑`, `↓`, `=` as on the page, `±` where the pair's judges disagreed; an answer alone where both sides have it, `Y→N` where not. */
function signOf({ grader, a, b, ...on }: PairReadingSummary): string {
	if (on.pending) return "…";
	if (on.ordersDisagree) return "±";
	if (on.bShare !== undefined)
		return on.bShare > 0.5 ? "↑" : on.bShare < 0.5 ? "↓" : "=";
	if (a === undefined && b === undefined) return "…";
	const [before, now] = [wordOf(a, grader), wordOf(b, grader)];
	return before === now ? `${now}` : `${before}→${now}`;
}

const isLost = (on: PairReadingSummary): boolean =>
	!on.pending && pairWentOf(on) === "worse";

interface CaseRow {
	name: string;
	/** What the file says it shows. */
	shows?: string;
	/** How far the version moved it on the first criterion: `+17`. */
	delta?: string;
	/** Its replays came out very differently. */
	isUnstable?: boolean;
	/** Its replays, each with its number as `show` takes it. */
	replays: { at: number; row: PairRow }[];
}

interface Column {
	name: string;
	/** Its number in the head, from 1. */
	nth: number;
	mustNotWorsen: boolean;
}

export interface CasesTable {
	columns: Column[];
	cases: CaseRow[];
}

const lostOn = ({ replays }: CaseRow, { name }: Column): number =>
	replays.filter(({ row }) =>
		row.readings.some((each) => each.reading === name && isLost(each)),
	).length;

/** In the order the page numbers them: "criterion 3" is the same one for the person and the agent. */
export const asNumbered = (
	verdicts: readonly CriterionVerdict[],
	final: string | undefined,
): CriterionVerdict[] =>
	questionsInBands(verdicts, final).flatMap(({ questions }) => questions);

export function casesTableOf(
	records: Records,
	{ setup: experiment }: ExperimentRecord,
	comparison: ComparisonRecord,
): CasesTable {
	const verdicts = Compare.stateOf(records, comparison.n)?.verdicts ?? [];
	const columns = asNumbered(verdicts, finalStepOf(experiment.file.read)).map(
		({ reading, guardrail }, at): Column => ({
			name: reading,
			nth: at + 1,
			mustNotWorsen: Boolean(guardrail),
		}),
	);
	const samples = new Map(comparison.setup.pairs.map(({ id, b }) => [id, b]));
	const byCase = Map.groupBy(
		pairRowsOf(records, comparison),
		(row) => row.case,
	);
	const summaries = new Map(
		caseSummariesOf([...byCase.values()].flat(), verdicts).map((each) => [
			each.case,
			each,
		]),
	);
	const goal = verdicts.find(({ reading }) => reading === columns[0]?.name);
	const deltaOn = (name: string) => {
		const delta = goal?.deltas.find((each) => each.case === name)?.delta;
		return goal && delta !== undefined
			? { delta: caseDeltaWordsOf(goal.grader, delta) }
			: {};
	};
	const cases = asListed(experiment, [...byCase.keys()]).map(
		(name): CaseRow => ({
			name,
			...deltaOn(name),
			isUnstable: summaries.get(name)?.unstable === true,
			...(experiment.file.read.cases[name]?.shows
				? { shows: experiment.file.read.cases[name].shows }
				: {}),
			replays: (byCase.get(name) ?? []).map((row, at) => ({
				at: Number(samples.get(row.id)?.split("/").at(-1)) || at + 1,
				row,
			})),
		}),
	);
	const [main] = columns;
	const guarded = columns.filter(({ mustNotWorsen }) => mustNotWorsen);
	const sum = (row: CaseRow, its: readonly Column[]) =>
		its.reduce((lost, each) => lost + lostOn(row, each), 0);
	return {
		columns,
		cases: cases.toSorted(
			(one, other) =>
				sum(other, guarded) - sum(one, guarded) ||
				(main ? lostOn(other, main) - lostOn(one, main) : 0) ||
				sum(other, columns) - sum(one, columns),
		),
	};
}

/** What the page's filters keep, each with its count, those with none left out: `says when differs 4 · a check fails 2`. */
function filtersText({ columns, cases }: CasesTable): string | undefined {
	const rows = cases.flatMap(({ replays }) => replays.map(({ row }) => row));
	const countOn = (is: (on: PairReadingSummary) => boolean) =>
		rows.filter(({ readings }) => readings.some(is)).length;
	const kept = [
		...columns.map(({ name }) => ({
			words: `${name} differs`,
			count: countOn(
				(on) =>
					on.reading === name && !["same", undefined].includes(pairWentOf(on)),
			),
		})),
		{
			words: "a check fails",
			count: countOn(
				({ grader, a = 1, b = 1 }) =>
					grader === "programmatic" && Math.min(a, b) < 1,
			),
		},
		{
			words: "judges disagree",
			count: countOn(({ ordersDisagree }) => ordersDisagree === true),
		},
		{
			words: "in an unstable case",
			count: cases
				.filter(({ isUnstable }) => isUnstable)
				.reduce((sum, { replays }) => sum + replays.length, 0),
		},
	].filter(({ count }) => count);
	return kept.length
		? `  of ${plural(rows.length, "pair")}: ${kept.map(({ words, count }) => `${words} ${count}`).join(" · ")}`
		: undefined;
}

export function casesTableLines({ columns, cases }: CasesTable): string[] {
	const answers = cases.flatMap(({ replays }) =>
		replays.flatMap(({ row }) => row.readings),
	);
	// a check answers at once: alone it says nothing yet of what judges are asked
	const byJudges = answers.filter(({ grader }) => grader !== "programmatic");
	const isJudged = (byJudges.length ? byJudges : answers).some(
		({ pending }) => !pending,
	);
	if (!isJudged || !columns.length) return [];
	const cells = cases.map(({ replays }) =>
		columns.map(({ name }) =>
			replays
				.map(({ row }) => {
					const its = row.readings.find(({ reading }) => reading === name);
					return its ? signOf(its) : "…";
				})
				.join(" "),
		),
	);
	const nameWide = Math.max(...cases.map(({ name }) => name.length));
	const wide = columns.map((_, at) =>
		Math.max(1, ...cells.map((row) => row[at]?.length ?? 0)),
	);
	const hasDelta = cases.some(({ delta }) => delta !== undefined);
	const isAnyUnstable = cases.some(({ isUnstable }) => isUnstable);
	// what is said of a case whole, after its replays
	const ofCase = ({ delta = "", isUnstable }: Partial<CaseRow>) => [
		...(hasDelta ? [delta] : []),
		...(isAnyUnstable ? [isUnstable ? "unstable" : ""] : []),
	];
	const wholeWide = [...(hasDelta ? [5] : []), ...(isAnyUnstable ? [8] : [])];
	const filters = filtersText({ columns, cases });
	const lineOf = (head: string, its: readonly string[]) =>
		`    ${head.padEnd(nameWide)}  ${its.map((each, at) => each.padEnd([...wide, ...wholeWide][at] ?? 0)).join("   ")}`.trimEnd();
	const guarded = columns.some(({ mustNotWorsen }) => mustNotWorsen);
	return [
		`  cases, a sign a replay: ${columns.map(({ nth, name, mustNotWorsen }) => `${nth} ${name}${mustNotWorsen ? " (must not get worse)" : ""}`).join(" · ")}`,
		`  ${guarded ? "lost on what must not get worse first, then on 1" : "lost on 1 first"} · ↑ better ↓ worse = same ± its judges disagree … to come; Y→N was yes, now no${hasDelta ? "; Δ the case's change on 1" : ""}${isAnyUnstable ? "; unstable: its replays came out very differently, one alone is not reliable" : ""}`,
		lineOf("", [
			...columns.map(({ nth }) => String(nth)),
			...(hasDelta ? ["Δ"] : []),
		]),
		...cases.map(({ name, shows, ...row }, at) =>
			lineOf(name, [
				...(cells[at] ?? []),
				...ofCase(row),
				...(shows ? [cut(shows, SHOWS_LONG)] : []),
			]),
		),
		...(filters ? [filters] : []),
	];
}

/** Why the version lost, by a judge that said so: of the two picks the one against it, who won said before its words, else what its own answer says. */
function reasonOf(
	answers: readonly PairJudgement[],
	a: string,
	b: string,
): string | undefined {
	const found = answers.find(
		({ side, value, why }) =>
			why && (side === "pair" ? value === 1 : side === "b"),
	);
	if (!found?.why) return undefined;
	const { side, shownFirst } = found;
	const why = cut(found.why, WHY_LONG);
	if (found.grader === "programmatic") return behindWords(found, why);
	return side === "pair" && shownFirst
		? `${a} won (${shownFirst === "a" ? "A" : "B"}): "${why}"`
		: reasonWithLetters(why, shownFirst, a, b);
}

/** Those told of all lost: the main criterion's own share, then the others', the room one leaves taken by the other. */
export function sharedOut<Lost extends { column: Pick<Column, "nth"> }>(
	lost: readonly Lost[],
): Lost[] {
	const main = lost.filter(({ column }) => column.nth === 1);
	const others = lost.filter(({ column }) => column.nth !== 1);
	const ofOthers = Math.min(
		others.length,
		WHY_LOST_MOST - Math.min(main.length, WHY_LOST_MAIN),
	);
	return [
		...main.slice(0, WHY_LOST_MOST - ofOthers),
		...others.slice(0, ofOthers),
	];
}

/**
 * One reason a case before a second of the same, the cases lost on every replay first: three alike are a cause, one alone
 * reads like chance. The main criterion has its share first. `all`: every one of them; `line`, the command that says them.
 */
export function whyLostLines(
	records: Records,
	comparison: ComparisonRecord,
	{ columns, cases }: CasesTable,
	{
		all = false,
		line = gbenchLine("show", comparison.setup.b, "--lost"),
	}: { all?: boolean; line?: string } = {},
): string[] {
	const { a, b } = comparison.setup;
	const byPair = answersByPair(records, comparison);
	const lost = columns.flatMap((column) =>
		cases.flatMap((row) => {
			const its = row.replays.flatMap(({ at, row: { id, readings } }) => {
				const on = readings.find(({ reading }) => reading === column.name);
				const why =
					on &&
					isLost(on) &&
					reasonOf(
						(byPair.get(id) ?? []).filter(
							({ reading }) => reading === column.name,
						),
						a,
						b,
					);
				return why ? [{ column, address: `${row.name}/${at}`, why }] : [];
			});
			return its.map((each, nth) => ({
				...each,
				nth,
				isEvery: its.length === row.replays.length,
			}));
		}),
	);
	if (!lost.length) return [];
	const inOrder = lost.toSorted(
		(one, other) =>
			one.nth - other.nth ||
			Number(other.column.mustNotWorsen) - Number(one.column.mustNotWorsen) ||
			Number(other.isEvery) - Number(one.isEvery),
	);
	const told = all ? inOrder : sharedOut(inOrder);
	const wide = Math.max(...told.map(({ address }) => address.length));
	const more = lost.length - told.length;
	return [
		"  why lost",
		...columns.flatMap((column) => {
			const its = told.filter((each) => each.column === column);
			return its.length
				? [
						`    ${column.nth} ${column.name}`,
						...its.map(
							({ address, why }) => `      ${address.padEnd(wide)}  ${why}`,
						),
					]
				: [];
		}),
		...(more ? [`    ${more} more: ${line}`] : []),
	];
}
