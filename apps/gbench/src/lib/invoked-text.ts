// Every command a printed line holds, in the form gbench was invoked with (T15): the CLI's printed text and the page's
// status (V3-18) say a restart or start line as the `next:` lines do, so it runs as printed.
import { invokedCommand, invokedLine } from "./command-lines";
import { VERB_NAMES } from "./verb-table";

/** A `gbench <verb>` inside a line (after a `: `, a `cd …; `, an `or `), or a bare `gbench` ending one after `: `. */
const EMBEDDED_COMMAND = new RegExp(
	`(?<![\\w@/.'-])gbench(?= (?:${VERB_NAMES.join("|")})(?: |$))|(?<=: )gbench$`,
	"g",
);

/**
 * A printed line with every command in it as gbench was invoked (T15): the one leading it, and those embedded in it, a
 * capture line's restart or doctor's start line, so they run as printed as the `next:` lines do. Prose keeps `gbench`.
 */
export const invokedText = (
	line: string,
	command = invokedCommand(),
): string =>
	command === "gbench"
		? line
		: invokedLine(line, command).replace(EMBEDDED_COMMAND, command);
