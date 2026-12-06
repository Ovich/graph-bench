// The y/n of `capture on`: asked on a terminal, never guessed where nobody can answer.
import { createInterface } from "node:readline/promises";

/** How long the person has to answer before the verb gives up (AGENTS.md rule 5). */
const ANSWER_TIMEOUT_MS = 120_000;

/** Whether the person said yes to `question`; false on no, on silence, and where stdin is no terminal. */
export async function askYesNo(question: string): Promise<boolean> {
	if (!process.stdin.isTTY) return false;
	const lines = createInterface({
		input: process.stdin,
		output: process.stderr,
	});
	try {
		const answer = await lines.question(`${question} [y/N] `, {
			signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
		});
		return /^y(es)?$/i.test(answer.trim());
	} catch {
		return false;
	} finally {
		lines.close();
	}
}
