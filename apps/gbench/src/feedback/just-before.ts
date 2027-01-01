// What the agent ran just before, the newest first: its judging panel's commands and the help it read aside.
import { type KeptCommand, Records } from "../records";

/** Older, a command is another piece of work's. */
const JUST_BEFORE_MS = 30 * 60_000;

const isHelp = ({ command }: KeptCommand) =>
	/ (?:--help|-h)(?: |$)/.test(command);

export const verbOf = (command: string) => command.split(" ")[1];

export const commandsJustBefore = (
	recordsFolder: string,
	now = Date.now(),
): KeptCommand[] =>
	Records.newestCommands(recordsFolder)
		.filter(
			(each) =>
				!each.by && !isHelp(each) && now - Date.parse(each.at) < JUST_BEFORE_MS,
		)
		.toReversed();
