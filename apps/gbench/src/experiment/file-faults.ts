// The faults of an experiment's file, each at the line it stands on, and what a line that refuses it says.
import { basename } from "node:path";
import type { ExperimentFile } from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import type { FileFault } from "./experiment-file";
import type { FileLines } from "./file-lines";

/** The file refused: what is wrong in it, a line for each of its lines. */
export function faultyFile(path: string, faults: readonly FileFault[]) {
	const byLine = [...Map.groupBy(faults, ({ line }) => line)];
	// V5-m8: the count heads the lines listed, faults sharing one said as such
	const counted =
		byLine.length === faults.length
			? plural(faults.length, "fault")
			: `${plural(faults.length, "fault")} on ${plural(byLine.length, "line")}`;
	return {
		refused: [
			`${basename(path)}: ${counted}`,
			// one line a place in the file, each of its reasons in it
			...byLine
				.sort(([one], [other]) => one - other)
				.map(
					([line, here]) =>
						`  line ${line}: ${here.map(({ why }) => why).join("; ")}`,
				),
		].join("\n"),
		// the same line again, once it is fixed
		next: [],
	};
}

/** The faults of one file, each at the line it stands on, under whoever decided it; and what is no fault, but told. */
export class Faults {
	readonly facts: string[] = [];

	constructor(
		private readonly read: ExperimentFile,
		private readonly lines: FileLines,
		readonly faults: FileFault[],
	) {}

	/** A fault at a line when there is one to say; whether there was. */
	atIf(line: string, why: string | undefined): boolean {
		if (why) this.at(line, why);
		return Boolean(why);
	}

	at(line: string, why: string, ...inside: string[]): void {
		const { by } = this.read;
		const keys = [by[inside.at(-1) ?? line] ?? by[line] ?? "agent", line];
		this.faults.push({
			line: this.lines.of([...keys, ...inside]),
			why: `${[line, ...inside].join(" › ")}: ${why}`,
		});
	}
}
