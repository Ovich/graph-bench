// A version's cases as the page lists them, in text: a line a case, a column a criterion, a sign a replay; those lost
// first, as an agent opens what stands on top. Under it a reason for what was lost, in its judge's own words.
import {
	type CriterionVerdict,
	type PairJudgement,
	type PairReadingSummary,
	type PairRow,
	reasonWithLetters,
} from "@graph-bench/contracts";
import { answersByPair, Compare, pairRowsOf } from "../compare";
import { gbenchLine } from "../lib/command-lines";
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

const isLost = ({ pending, bShare, a, b }: PairReadingSummary): boolean =>
	!pending &&
	(bShare === undefined
		? a !== undefined && b !== undefined && b < a
		: bShare < 0.5);

interface CaseRow {
	name: string;
	/** What the file says it shows. */
	shows?: string;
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

/**
 * In the order the page numbers them (its questions.ts, `groupsOf`): what is to improve, the graded after it, what must not
 * get worse last; graded, the one that decides has its group first. "Criterion 3" is the same one for the person and the agent.
 */
export function asNumbered(
	verdicts: readonly CriterionVerdict[],
	final: string | undefined,
): CriterionVerdict[] {
	const isSeen = ({ nodes }: CriterionVerdict) =>
		final !== undefined && nodes.includes(final);
	const seen = verdicts.filter(isSeen).length;
	const isAtTwo = seen > 0 && seen < verdicts.length;
	const isGradedFirst =
		!isAtTwo &&
		verdicts.find(({ guardrail }) => !guardrail)?.grader === "single";
	const placeOf = (each: CriterionVerdict) => {
		const isGraded = each.grader === "single";
		if (each.guardrail) return isGraded ? 5 : 4;
		if (isGraded) return isGradedFirst ? 0 : 3;
		return isAtTwo && isSeen(each) ? 1 : 2;
	};
	return verdicts.toSorted((one, other) => placeOf(one) - placeOf(other));
}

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
	const cases = asListed(experiment, [...byCase.keys()]).map(
		(name): CaseRow => ({
			name,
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
	const lineOf = (head: string, its: readonly string[]) =>
		`    ${head.padEnd(nameWide)}  ${its.map((each, at) => each.padEnd(wide[at] ?? 0)).join("   ")}`.trimEnd();
	const guarded = columns.some(({ mustNotWorsen }) => mustNotWorsen);
	return [
		`  cases, a sign a replay: ${columns.map(({ nth, name, mustNotWorsen }) => `${nth} ${name}${mustNotWorsen ? " (must not get worse)" : ""}`).join(" · ")}`,
		`  ${guarded ? "lost on what must not get worse first, then on 1" : "lost on 1 first"} · ↑ better ↓ worse = same ± its judges disagree … to come; Y→N was yes, now no`,
		lineOf(
			"",
			columns.map(({ nth }) => String(nth)),
		),
		...cases.map(({ name, shows }, at) =>
			lineOf(name, [
				...(cells[at] ?? []),
				...(shows ? [cut(shows, SHOWS_LONG)] : []),
			]),
		),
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
