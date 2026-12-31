// An experiment on its way to start (store-capture §15, slice 3), kept at each `start <graph>` and each `start <file>` refused:
// what the page shows of it is `reading/setups.ts`'s; nothing of it is printed to the agent.
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import type { Records } from "../records";
import { readExperimentFile } from "./experiment-file";
import { questionsOf } from "./reading/final-step";

/** The file read as it is now, no experiment made of it. */
export function setupNoted(
	records: Records,
	folder: string,
	path: string,
): void {
	const before = records.setups.get(path);
	const read = readExperimentFile(readFileSync(path, "utf8"));
	const { file } = read;
	const unfilled =
		read.unfilled.length +
		read.faults.filter(({ why }) => why.startsWith("fill:")).length;
	const written = file ? questionsOf(file).length : 0;
	records.setups.put({
		path,
		file: relative(folder, path).replaceAll("\\", "/"),
		graph: file?.workOn.graph ?? before?.graph ?? "",
		...(file?.see && !file.see.includes("<fill:") ? { goal: file.see } : {}),
		at: new Date().toISOString(),
		done: written && !unfilled ? 2 : 1,
		questions: {
			written,
			of: Math.max(written, before?.questions.of ?? 1),
		},
	});
}
