// What the agent typed and what it was answered, as printed: a line a command in the project's records folder, written
// by the CLI once it has answered, so a help text and a mistyped line are there too, whether a bench runs or not.
import { existsSync, readFileSync, statSync } from "node:fs";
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

export const COMMANDS_FILE = "commands.jsonl";
/** Those before, one file of them: with it the oldest go. */
const BEFORE_FILE = "commands-before.jsonl";

/** Oldest first. */
export const commandFilesOf = (recordsFolder: string) =>
	[BEFORE_FILE, COMMANDS_FILE].map((name) => join(recordsFolder, name));

const statOf = (path: string) => statSync(path, { throwIfNoEntry: false });

/** Moves with each command kept. */
export const commandsMark = (recordsFolder: string): string =>
	commandFilesOf(recordsFolder)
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
			commands: commandFilesOf(recordsFolder)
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
