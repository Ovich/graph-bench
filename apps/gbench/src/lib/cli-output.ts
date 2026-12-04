// PD42's output rules: `next:` lines runnable as printed in sh and PowerShell; `--json` prints one envelope.
import type { ExitCode, VerbAnswer } from "@graph-bench/contracts";

/** PD33's exit codes the CLI itself gives; the instance's answers carry their own. */
export const EXIT = {
	done: 0,
	failed: 1,
	refused: 2,
	stillRunning: 3,
	serverUnreachable: 5,
} as const satisfies Record<string, ExitCode>;

/** An answer the CLI builds itself, refusing what it typed (exit 2). */
export function refusalAnswer(
	kind: string,
	address: string,
	text: string,
	next: string[],
): VerbAnswer {
	return {
		kind,
		address,
		text,
		data: { refused: text },
		truncated: false,
		next,
		exit: EXIT.refused,
	};
}

/** A `next:` line that only repeats the command that just failed teaches nothing (v3-F9). */
function nextLinesBeyond(answer: VerbAnswer, typedCommand: string): string[] {
	if (answer.exit === EXIT.done) return answer.next;
	return answer.next.filter((line) => line.trim() !== typedCommand.trim());
}

/** Prints the answer's text then its `next:` lines, or the envelope with `--json`, and exits with its code. */
export function printAnswer(
	answer: VerbAnswer,
	asJson: boolean,
	typedCommand: string,
): never {
	const next = nextLinesBeyond(answer, typedCommand);
	if (asJson) {
		const envelope = {
			kind: answer.kind,
			address: answer.address,
			data: answer.data,
			truncated: answer.truncated,
			next,
		};
		console.log(JSON.stringify(envelope, null, 2));
	} else {
		console.log(answer.text);
		for (const line of next) console.log(`next: ${line}`);
	}
	process.exit(answer.exit);
}
