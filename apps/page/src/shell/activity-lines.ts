// The acts of Activity: rows that say one thing read as one line.
import type { ActivityRow } from "@graph-bench/contracts";

/** One line of Activity: its first row, and the rows it stands for (itself and the alike events folded into it). */
export interface ActivityLine {
	row: ActivityRow;
	alike: ActivityRow[];
}

/** One line per act: a run's rows read as one line, and the bench's same event in the same second (one per graph of a server) too (experience-fixes#D16). */
export function linesOf(rows: ActivityRow[]): ActivityLine[] {
	const lines: ActivityLine[] = [];
	for (const row of rows) {
		const previous = lines.at(-1);
		if (previous && isSameAct(previous, row)) {
			previous.alike.push(row);
			// The agent's own line speaks for the act; else the newest event (v2-F2).
			if (row.kind === "verb" || previous.row.kind !== "verb")
				previous.row = row;
		} else lines.push({ row, alike: [row] });
	}
	return lines;
}

/**
 * One act: an attach's per-graph rows and its verb, rows of one run (its start, its end, the agent's command), or the same event in the same second (v2-F2, v2-X4).
 * A line holds one command: a later verb on the same run (`show <run>/0001`) is its own act, never the run's (v2-F10).
 */
function isSameAct(line: ActivityLine, row: ActivityRow): boolean {
	const first = line.alike[0];
	if (!first) return false;
	if (isSameWork(line.row, row)) return true;
	const hasCommand = line.alike.some((each) => each.kind === "verb");
	if (row.kind === "verb" && hasCommand) return false;
	// An attach's per-graph rows are said by the verb row that follows them: one line, the verb's (v2-F2 (b)).
	if (first.saidByVerb)
		return !hasCommand && (row.kind === "verb" || row.saidByVerb === true);
	if (row.run !== undefined)
		return first.run === row.run && first.graphId === row.graphId;
	return (
		row.kind === "event" &&
		first.kind === "event" &&
		first.run === undefined &&
		first.text === row.text &&
		first.at.slice(0, 19) === row.at.slice(0, 19)
	);
}

const verbOf = (row: ActivityRow) => row.command?.split(" ")[1];

/** The agent at one thing, act after act: the same command, a lab made or sent each time. */
const isSameWork = (one: ActivityRow, next: ActivityRow): boolean =>
	one.kind === "verb" &&
	next.kind === "verb" &&
	one.act &&
	next.act &&
	one.lab !== undefined &&
	next.lab !== undefined &&
	verbOf(one) === verbOf(next);
