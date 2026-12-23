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
import type { Records } from "../records";

const HALT_KEY = "experiment_halt";

const LINE_VERBS: readonly VerbName[] = ["start", "try", "finish"];

/** What stopped it, as its line answered: the line, its first answer line, the answer's next line. */
interface Halt {
	verb: VerbName;
	command: string;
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
	 * of the experiment's: its failure is the look's (`show <commit>` reads it), the experiment's state its own.
	 */
	note(
		records: Records,
		verb: VerbName,
		command: string,
		{ exit, text, next }: Pick<VerbAnswer, "exit" | "text" | "next">,
		flags: VerbRequest["flags"] = {},
	): void {
		if (!LINE_VERBS.includes(verb)) return;
		if (verb === "try" && flags.only !== undefined) return;
		const halt: Halt | undefined = goesOn(exit)
			? undefined
			: {
					verb,
					command,
					cause: text.split("\n")[0] ?? "",
					...(next[0] ? { next: lineKindOf(next[0]).line } : {}),
					who: next.some((each) => lineKindOf(each).kind === "ask")
						? "person"
						: "agent",
					at: new Date().toISOString(),
				};
		if (halt || Halts.last(records))
			records.meta.set(HALT_KEY, halt ? JSON.stringify(halt) : "");
	},
	last(records: Pick<Records, "meta">): Halt | undefined {
		const kept = records.meta.get(HALT_KEY);
		return kept ? (JSON.parse(kept) as Halt) : undefined;
	},
};
