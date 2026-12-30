// What last stopped an experiment's line (T50): a refusal, a stop or an error `start`, `try` or `finish` answered, kept in
// the records until one of them answers again, so the page and `show` say it with its cause after the line is gone and
// after the bench started again.
import {
	EXIT,
	type VerbAnswer,
	type VerbName,
	type VerbRequest,
	type VersionStop,
} from "@graph-bench/contracts";
import { dayBudgetOf } from "../cost";
import { gbenchLine, lineKindOf } from "../lib/command-lines";
import { LINE_MARKS, type Records, type RecordsReader } from "../records";
import { Work } from "./work";

const LINE_VERBS: readonly VerbName[] = ["start", "try", "finish"];

/** What stopped it, in the project's kept names: the answer's first line, its next line. */
interface Halt {
	verb: VerbName;
	cause: string;
	next?: string;
	who: "agent" | "person";
	at: string;
}

/** By `exp:<n>/<version>`, in the project's kept names. */
type VersionStops = Record<string, VersionStop>;

const stopsIn = (records: Pick<RecordsReader, "meta">): VersionStops =>
	JSON.parse(records.meta.get(LINE_MARKS.versionStops) || "{}");

const stopKeyOf = (n: number, version: string) => `exp:${n}/${version}`;

const goesOn = (exit: VerbAnswer["exit"]) =>
	exit === EXIT.done || exit === EXIT.stillRunning;

/** `stopped · over the project's budget, a day's of $17.20 in all takes it to its end`: what stopped a version, and what the day needs. */
export const stopTextOf = ({ words, needs }: VersionStop): string =>
	needs === undefined
		? words
		: `${words}, a day's of $${needs.toFixed(2)} in all takes it to its end`;

export const Halts = {
	/**
	 * Each answer of a line's verb: kept when it stopped there, cleared when one went on. V9-1: an `--only` look is no line
	 * of the experiment's: its failure is the look's (`show <commit>` reads it), the experiment's state its own. The answer
	 * is the verb's own, before its versions are numbered as the experiment's: whoever reads the halt numbers it.
	 */
	note(
		records: Records,
		verb: VerbName,
		{ exit, text, next }: Pick<VerbAnswer, "exit" | "text" | "next">,
		flags: VerbRequest["flags"] = {},
	): void {
		if (!LINE_VERBS.includes(verb)) return;
		if (verb === "try" && flags.only !== undefined) return;
		const halt: Halt | undefined = goesOn(exit)
			? undefined
			: {
					verb,
					cause: text.split("\n")[0] ?? "",
					...(next[0] ? { next: lineKindOf(next[0]).line } : {}),
					who: next.some((each) => lineKindOf(each).kind === "ask")
						? "person"
						: "agent",
					at: new Date().toISOString(),
				};
		if (halt || Halts.last(records))
			records.meta.set(LINE_MARKS.halt, halt ? JSON.stringify(halt) : "");
	},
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
		Halts.isBudgets(halt) && halt.at >= (dayBudgetOf(records)?.at ?? ""),
	/** A version's replays stopped its line. */
	versionStopped(
		records: Records,
		n: number,
		version: string,
		{
			kind,
			words,
			needs,
			fixFirst,
			line,
		}: Pick<VersionStop, "kind" | "words" | "needs" | "fixFirst" | "line">,
		at: Date,
	): void {
		const began = Work.began(records);
		const stop: VersionStop = {
			kind,
			words: `stopped · ${words}`,
			...(needs === undefined ? {} : { needs }),
			...(fixFirst?.length ? { fixFirst, ...(line ? { line } : {}) } : {}),
			...(began ? { startedAt: new Date(began.recordedAt).toISOString() } : {}),
			at: at.toISOString(),
		};
		records.meta.set(
			LINE_MARKS.versionStops,
			JSON.stringify({ ...stopsIn(records), [stopKeyOf(n, version)]: stop }),
		);
	},
	/** A line had all it asked of these versions. */
	versionsWentThrough(
		records: Records,
		n: number,
		versions: readonly string[],
	): void {
		const stops = stopsIn(records);
		const gone = versions
			.map((each) => stopKeyOf(n, each))
			.filter((key) => key in stops);
		if (!gone.length) return;
		for (const key of gone) delete stops[key];
		records.meta.set(LINE_MARKS.versionStops, JSON.stringify(stops));
	},
	/** What stopped a version's last line; none while a line is at work on it. */
	stopOf: (
		records: RecordsReader,
		n: number,
		version: string,
	): VersionStop | undefined =>
		Work.isOn(records, version)
			? undefined
			: stopsIn(records)[stopKeyOf(n, version)],
};
