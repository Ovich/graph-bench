// What the agent typed and what it was answered, as printed: a line a command in the project's records folder, written
// by the CLI once it has answered, so a help text and a mistyped line are there too, whether a bench runs or not.
import {
	appendFileSync,
	existsSync,
	readFileSync,
	renameSync,
	rmSync,
	statSync,
} from "node:fs";
import { join } from "node:path";

export interface KeptCommand {
	id: string;
	/** When it was answered. */
	at: string;
	/** As typed, quoted to run again. */
	command: string;
	/** All it printed, a very long one cut. */
	output: string;
	/** How long it was, uncut. */
	chars: number;
	exit: number;
	/** What it speaks of: `gbench://<project>/<graph>/<run>`. */
	address: string;
	isAct: boolean;
	/** Run by the project's judging panel; else by the agent. */
	by?: "panel";
}

const COMMANDS_FILE = "commands.jsonl";
/** Those before, one file of them: with it the oldest go. */
const BEFORE_FILE = "commands-before.jsonl";
const FILE_BYTES_MOST = 4_000_000;
const OUTPUT_CHARS_MOST = 200_000;

const filesOf = (recordsFolder: string) =>
	[BEFORE_FILE, COMMANDS_FILE].map((name) => join(recordsFolder, name));

const statOf = (path: string) => statSync(path, { throwIfNoEntry: false });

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
	const [before = "", path = ""] = filesOf(recordsFolder);
	if ((statOf(path)?.size ?? 0) > FILE_BYTES_MOST) renameSync(path, before);
}

/** Moves with each command kept. */
export const commandsMark = (recordsFolder: string): string =>
	filesOf(recordsFolder)
		.map((path) => statOf(path))
		.map((stat) => (stat ? `${stat.size}@${stat.mtimeMs}` : ""))
		.join(" ");

let read: { of: string; commands: KeptCommand[] } | undefined;

/** Oldest first; read again only once one was added. */
export function keptCommands(recordsFolder: string): KeptCommand[] {
	const of = `${recordsFolder} ${commandsMark(recordsFolder)}`;
	if (read?.of !== of)
		read = {
			of,
			commands: filesOf(recordsFolder)
				.filter((path) => existsSync(path))
				.flatMap((path) => readFileSync(path, "utf8").split("\n"))
				.flatMap((line) => {
					try {
						return [JSON.parse(line) as KeptCommand];
					} catch {
						return [];
					}
				}),
		};
	return read.commands;
}

export function forgetCommands(recordsFolder: string): void {
	for (const path of filesOf(recordsFolder)) rmSync(path, { force: true });
}
