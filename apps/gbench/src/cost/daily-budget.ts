// The project's daily budget: dollars a day, kept in its gbench.json, set in the person's words; a day's extension, the
// person's too, gone with the day. A day starts at this machine's midnight, and so does what is counted on it.
import { askLine } from "../lib/command-lines";
import { moneyText } from "../lib/money-text";
import {
	BUDGET_EXTENSION_KEY,
	DAILY_BUDGET_KEY,
	type Records,
	type RecordsReader,
	SPENDING_CAP_KEY,
} from "../records";
import { Versions } from "../versions";

/** What the agent proposes to a person who gave none. */
const PROPOSED_DOLLARS_A_DAY = 15;

/** The line that sets a daily budget, as the refusals give it. */
export const CAP_LINE = askLine("budget", String(PROPOSED_DOLLARS_A_DAY));

interface Given {
	dollars: number;
	/** The person's words. */
	ok: string;
	at: string;
}

/** What may be spent today. */
export interface DayBudget {
	aDay: number;
	/** Today's extension; 0 with none. */
	extension: number;
	/** The person's words for each, where they are known: an amount written in the file by hand has none. */
	ok?: string;
	extensionOk?: string;
	/** When what may be spent last changed: an amount given, or the day begun. */
	at: string;
}

type ReadsBudget = Pick<RecordsReader, "meta" | "project" | "today">;

const givenAt = (
	{ meta }: Pick<RecordsReader, "meta">,
	key: string,
): Given | undefined => {
	const kept = meta.get(key);
	return kept ? (JSON.parse(kept) as Given) : undefined;
};

/** The file's amount; none where it has none, or can't be read (doctor says so): then the last one given stands. */
function inFile(folder: string): number | undefined {
	try {
		return Versions.placeOf(folder).config.dollarsADay;
	} catch {
		return undefined;
	}
}

/** Undefined while the person gave no daily budget: nothing paid is sent. */
export function dayBudgetOf(records: ReadsBudget): DayBudget | undefined {
	const given = givenAt(records, DAILY_BUDGET_KEY);
	const aDay = inFile(records.project.folder) ?? given?.dollars;
	if (aDay === undefined) return undefined;
	const { startedAt } = records.today();
	const last = givenAt(records, BUDGET_EXTENSION_KEY);
	const extended = last && last.at >= startedAt ? last : undefined;
	return {
		aDay,
		extension: extended?.dollars ?? 0,
		...(given?.dollars === aDay ? { ok: given.ok } : {}),
		...(extended ? { extensionOk: extended.ok } : {}),
		at: [startedAt, given?.at ?? "", extended?.at ?? ""].sort().at(-1) ?? "",
	};
}

/** Dollars a day, kept in the records: what stands where a checkout's file has none. */
export function setDailyBudget(
	{ meta }: Pick<Records, "meta">,
	dollars: number,
	ok: string,
	at: string,
): void {
	meta.set(DAILY_BUDGET_KEY, JSON.stringify({ dollars, ok, at }));
}

/** Today's extension, in place of any given before it today. */
export function setExtension(
	{ meta }: Pick<Records, "meta">,
	dollars: number,
	ok: string,
	at: string,
): void {
	meta.set(BUDGET_EXTENSION_KEY, JSON.stringify({ dollars, ok, at }));
}

/** The person's yes to so much more today that `needs` dollars may be spent in all, asked for. */
export function extendLine(records: ReadsBudget, needs: number): string {
	const more = needs - (dayBudgetOf(records)?.aDay ?? 0);
	return askLine(
		"budget",
		"--extend",
		(Math.ceil(Math.max(0, more) * 100 - 1e-6) / 100).toFixed(2),
	);
}

/** ` (the $20.00 given before had no end; a budget is a day's now)`: why a project that had one is asked again. */
export function oldBudgetWords({ meta }: Pick<RecordsReader, "meta">): string {
	const old = meta.get(SPENDING_CAP_KEY);
	return old
		? ` (the ${moneyText((JSON.parse(old) as Given).dollars)} given before had no end; a budget is a day's now)`
		: "";
}
