// What last stopped an experiment's line (T50): a refusal, a stop or an error `start`, `try` or `finish` answered, kept in
// the records until one of them answers again, so the page and `show` say it with its cause after the line is gone and
// after the bench started again.
import {
	EXIT,
	type VerbAnswer,
	type VerbName,
	type VerbRequest,
} from "@graph-bench/contracts";
import { lineKindOf } from "../lib/command-lines";
import { LINE_MARKS, type Records } from "../records";

const LINE_VERBS: readonly VerbName[] = ["start", "try", "finish"];

/** What stopped it, in the project's kept names: the answer's first line, its next line. */
interface Halt {
	verb: VerbName;
	cause: string;
	next?: string;
	who: "agent" | "person";
	at: string;
}

const goesOn = (exit: VerbAnswer["exit"]) =>
	exit === EXIT.done || exit === EXIT.stillRunning;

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
	last(records: Pick<Records, "meta">): Halt | undefined {
		const kept = records.meta.get(LINE_MARKS.halt);
		return kept ? (JSON.parse(kept) as Halt) : undefined;
	},
};
