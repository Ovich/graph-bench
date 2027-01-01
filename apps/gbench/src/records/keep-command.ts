// What the agent typed, kept as it is answered (`commands-kept.ts` says what a line is and reads them).
import {
	appendFileSync,
	existsSync,
	renameSync,
	rmSync,
	statSync,
} from "node:fs";
import { join } from "node:path";
import {
	COMMANDS_FILE,
	commandFilesOf,
	type KeptCommand,
} from "./commands-kept";

const FILE_BYTES_MOST = 4_000_000;
const OUTPUT_CHARS_MOST = 200_000;

/** Kept for a project that has records only: a command never makes one. */
export function keepCommand(
	recordsFolder: string,
	given: Omit<KeptCommand, "id" | "at" | "chars">,
): void {
	if (!existsSync(recordsFolder)) return;
	const { output } = given;
	const kept: KeptCommand = {
		...given,
		id: crypto.randomUUID(),
		at: new Date().toISOString(),
		chars: output.length,
		output:
			output.length > OUTPUT_CHARS_MOST
				? `${output.slice(0, OUTPUT_CHARS_MOST)}\n… ${output.length - OUTPUT_CHARS_MOST} more characters, not kept here: the agent saw them`
				: output,
	};
	appendFileSync(
		join(recordsFolder, COMMANDS_FILE),
		`${JSON.stringify(kept)}\n`,
	);
}

/** The oldest go once there are too many: the instance's alone, one for a project, so no command adding its line loses one. */
export function dropOldCommands(recordsFolder: string): void {
	const [before = "", path = ""] = commandFilesOf(recordsFolder);
	if ((statSync(path, { throwIfNoEntry: false })?.size ?? 0) > FILE_BYTES_MOST)
		renameSync(path, before);
}

export function forgetCommands(recordsFolder: string): void {
	for (const path of commandFilesOf(recordsFolder))
		rmSync(path, { force: true });
}
