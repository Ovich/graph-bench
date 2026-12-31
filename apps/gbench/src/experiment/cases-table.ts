// A version's cases as the page lists them, in text: a line a case, a column a criterion, a sign a replay; those lost
// first, as an agent opens what stands on top. Under it a reason for what was lost, in its judge's own words.
import {
	type PairJudgement,
	type PairReadingSummary,
	type PairRow,
	reasonWithLetters,
} from "@graph-bench/contracts";
import { answersByPair, Compare, pairRowsOf } from "../compare";
import { gbenchLine } from "../lib/command-lines";
import type { ComparisonRecord, ExperimentRecord, Records } from "../records";
import { asListed } from "./waves";

const WHY_LOST_MOST = 8;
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

export function casesTableOf(
	records: Records,
	{ setup: experiment }: ExperimentRecord,
	comparison: ComparisonRecord,
): CasesTable {
	const verdicts = Compare.stateOf(records, comparison.n)?.verdicts ?? [];
	const columns = verdicts
		.toSorted((one, other) => Number(one.guardrail) - Number(other.guardrail))
		.map(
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

/** Why the version lost, by a judge that said so: of the two picks the one against it, else what its own answer says. */
function reasonOf(
	answers: readonly PairJudgement[],
	a: string,
	b: string,
): string | undefined {
	const found = answers.find(
		({ side, value, why }) =>
			why && (side === "pair" ? value === 1 : side === "b"),
	);
	return found?.why
		? reasonWithLetters(cut(found.why, WHY_LONG), found.shownFirst, a, b)
		: undefined;
}

/**
 * One reason a case before a second of the same, the cases lost on every replay first: three alike are a cause, one alone
 * reads like chance. `all`: every one of them.
 */
export function whyLostLines(
	records: Records,
	comparison: ComparisonRecord,
	{ columns, cases }: CasesTable,
	all = false,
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
	const told = lost
		.toSorted(
			(one, other) =>
				one.nth - other.nth ||
				Number(other.column.mustNotWorsen) - Number(one.column.mustNotWorsen) ||
				Number(other.isEvery) - Number(one.isEvery),
		)
		.slice(0, all ? undefined : WHY_LOST_MOST);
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
		...(more ? [`    ${more} more: ${gbenchLine("show", b, "--lost")}`] : []),
	];
}
