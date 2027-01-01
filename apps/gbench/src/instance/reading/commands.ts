// What the agent typed, as the page lists it: each with where it leads and what its answer weighs.
import type { AgentCommand, AgentCommandOutput } from "@graph-bench/contracts";
import type { RecordsReader } from "../../records/reader";
import { addressedPlace, placedRow } from "./activity";

/** The commands the page lists: the newest. */
const COMMANDS_LISTED_MOST = 500;
/** A token is about so many characters of an answer. */
const CHARS_A_TOKEN = 4;

export const commandsListed = (records: RecordsReader): AgentCommand[] =>
	records.commands
		.kept()
		.slice(-COMMANDS_LISTED_MOST)
		.map(({ id, at, command, exit, address, isAct, chars, by }) => {
			const { graphId, run, lab } = placedRow(records, {
				seq: 0,
				at,
				kind: "verb",
				act: isAct,
				text: "",
				...addressedPlace(address),
			});
			return {
				id,
				at,
				command,
				exit,
				act: isAct,
				tokens: Math.ceil(chars / CHARS_A_TOKEN),
				...(by && { by }),
				...(graphId && { graphId }),
				...(run && { run }),
				...(lab !== undefined && { lab }),
			};
		});

/** All the agent saw; undefined once it is kept no more. */
export function commandOutput(
	records: RecordsReader,
	id: string,
): AgentCommandOutput | undefined {
	const kept = records.commands.kept().find((each) => each.id === id);
	return kept && { output: kept.output };
}
