// The open Activity's rows, in time: each command the agent typed, and what the bench did on its own.
import type { ActivityRow, AgentCommand } from "@graph-bench/contracts";
import { type ActivityLine, linesOf } from "./activity-lines";

export type ShownRow =
	| { at: string; key: string; command: ShownCommand }
	| { at: string; key: string; line: ActivityLine };

/** `kept`: its answer can be read; one with none has the one line the records say of it. */
export type ShownCommand = Pick<
	AgentCommand,
	"command" | "act" | "graphId" | "run" | "lab"
> &
	({ kept: AgentCommand } | { kept?: undefined; said: string });

/** A command is kept once it has printed: so long after the bench noted what it did, at most. */
const KEPT_WITHIN_MS = 30_000;

/** The bench notes a command without how its answer was to be printed. */
const withoutForm = (command: string) =>
	command.replace(/ --(?:json|pretty)(?= |$)/g, "");

const isNoted = (row: ActivityRow, commands: readonly AgentCommand[]) =>
	commands.some((each) => {
		const after = Date.parse(each.at) - Date.parse(row.at);
		return (
			withoutForm(each.command) === withoutForm(row.command ?? "") &&
			after > -1_000 &&
			after < KEPT_WITHIN_MS
		);
	});

/** A line of the records that a command said is that command's row; those of before commands were kept stand as they are. */
export function shownRowsOf(
	rows: ActivityRow[],
	commands: readonly AgentCommand[],
): ShownRow[] {
	const noted = linesOf(rows).flatMap((line): ShownRow[] => {
		const verbs = line.alike.filter(({ kind }) => kind === "verb");
		if (verbs.length === 0)
			return [{ at: line.row.at, key: `${line.alike[0]?.seq}`, line }];
		return verbs
			.filter((row) => !isNoted(row, commands))
			.map((row) => ({
				at: row.at,
				key: `${row.seq}`,
				command: { ...row, command: row.command ?? row.text, said: row.text },
			}));
	});
	const typed = commands.map(
		(each): ShownRow => ({
			at: each.at,
			key: each.id,
			command: { ...each, kept: each },
		}),
	);
	return [...noted, ...typed].sort((one, other) =>
		one.at < other.at ? -1 : one.at > other.at ? 1 : 0,
	);
}

/** As the row says it: `gbench` is every command's, and goes unsaid but where nothing follows it. */
export const commandWords = ({ command }: Pick<ShownCommand, "command">) =>
	command.replace(/^gbench /, "");
