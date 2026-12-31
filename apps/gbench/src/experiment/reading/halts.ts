// What last stopped an experiment's line (T50): a refusal, a stop or an error `start`, `try` or `finish` answered, kept in
// the records until one of them answers again, so the page and `show` say it with its cause after the line is gone and
// after the bench started again.
import type { VerbName, VersionStop } from "@graph-bench/contracts";
import { dayBudgetOf } from "../../cost/reading";
import { gbenchLine } from "../../lib/command-lines";
import { LINE_MARKS, type RecordsReader } from "../../records/reader";
import { WorkNow } from "./work-now";

/** What stopped it, in the project's kept names: the answer's first line, its next line. */
export interface Halt {
	verb: VerbName;
	cause: string;
	next?: string;
	who: "agent" | "person";
	at: string;
}

/** By `exp:<n>/<version>`, in the project's kept names. */
type VersionStops = Record<string, VersionStop>;

export const stopsIn = (records: Pick<RecordsReader, "meta">): VersionStops =>
	JSON.parse(records.meta.get(LINE_MARKS.versionStops) || "{}");

export const stopKeyOf = (n: number, version: string) => `exp:${n}/${version}`;

/** `stopped · over the project's budget, a day's of $17.20 in all takes it to its end`: what stopped a version, and what the day needs. */
export const stopTextOf = ({ words, needs }: VersionStop): string =>
	needs === undefined
		? words
		: `${words}, a day's of $${needs.toFixed(2)} in all takes it to its end`;

export const HaltsReading = {
	last(records: Pick<RecordsReader, "meta">): Halt | undefined {
		const kept = records.meta.get(LINE_MARKS.halt);
		return kept ? (JSON.parse(kept) as Halt) : undefined;
	},
	/** The budget refused it. */
	isBudgets: ({ next }: Pick<Halt, "next">): boolean =>
		next?.startsWith(gbenchLine("budget")) === true,
	/** The budget refused it, and since then none was given and no new day began. */
	waitsForBudget: (
		records: Pick<RecordsReader, "meta" | "project" | "today">,
		halt: Pick<Halt, "next" | "at">,
	): boolean =>
		HaltsReading.isBudgets(halt) && halt.at >= (dayBudgetOf(records)?.at ?? ""),
	/** What stopped a version's last line; none while a line is at work on it. */
	stopOf: (
		records: RecordsReader,
		n: number,
		version: string,
	): VersionStop | undefined =>
		WorkNow.isOn(records, version)
			? undefined
			: stopsIn(records)[stopKeyOf(n, version)],
};

/** A line's stop on judge files no agent asked for or answered (the two `judged` throws): over once none waits (SH3-3, V5-1). */
export const isJudgesStop = (cause: string): boolean =>
	/files? (not judged, no result|to judge and no judging (?:panel|agent) asked|taken and not answered)/.test(
		cause,
	);
