// What a command answers when the bench did not answer it: busy is exit 3 with the same line (CLI decision 6), gone or
// broken is exit 1 and says which; `--stop` is offered only for a bench that is broken, never one busy or of another build,
// whose own process that would not stop is named (IS-2).
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { refusalAnswer } from "../lib/cli-output";
import { gbenchLine } from "../lib/command-lines";
import { treeStopLine } from "../lib/process-tree";
import { goesOn } from "../lib/verb-table";
import { GatherPaused, RecordsNotCopied } from "../records";
import {
	InstanceBusy,
	InstanceSending,
	InstanceUpgrading,
	PreviousInstanceWontStop,
} from "./busy-instance";
import { InstanceTooNew } from "./instance-version";

/** The bench went away while it answered, or just before. */
const isCutOff = (error: unknown): boolean =>
	["ECONNRESET", "ConnectionClosed", "ConnectionRefused"].includes(
		String((error as { code?: unknown }).code),
	);

const stillRunning = (
	address: string,
	text: string,
	next: string[],
): VerbAnswer => ({
	kind: "still-running",
	address,
	text,
	data: { stillRunning: true },
	truncated: false,
	next,
	exit: EXIT.stillRunning,
});

const failed = (address: string, text: string, next: string[]): VerbAnswer => ({
	kind: "failed",
	address,
	text,
	data: { failed: text },
	truncated: false,
	next,
	exit: EXIT.failed,
});

/** A held verb the instance did not answer within its bound is still running (PD33: 3), never a failure (R12). */
export function verbFailureAnswer(
	error: unknown,
	address: string,
	typed: string[],
): VerbAnswer {
	const sameLine = gbenchLine(...typed);
	// T38: nothing was sent: said as not started, never as queued or running
	if (error instanceof InstanceBusy)
		return {
			kind: "not-started",
			address,
			text: error.message,
			data: { notStarted: error.message },
			truncated: false,
			next: [sameLine],
			exit: EXIT.stillRunning,
		};
	if (error instanceof InstanceSending || error instanceof InstanceUpgrading)
		return stillRunning(address, error.message, [sameLine]);
	// IS-2: the one the person upgraded from would not end, even by force: the line that ends its tree, then this one
	if (error instanceof PreviousInstanceWontStop)
		return failed(address, error.message, [treeStopLine(error.pid), sameLine]);
	// graph-bench-connect#D9: an older CLI refuses a newer instance, naming its version; the newer CLI runs the line
	if (error instanceof InstanceTooNew)
		return refusalAnswer("instance", address, error.message, [
			`npx -y graph-bench@${error.instanceVersion}${sameLine.slice("gbench".length)}`,
		]);
	// T119: a gather stopped by a file in use goes on at the next start, its journal says where
	if (error instanceof GatherPaused)
		return stillRunning(address, error.message, [sameLine]);
	if (error instanceof RecordsNotCopied)
		return refusalAnswer("instance", address, error.message, ["gbench"]);
	// T47: a line that goes on is joined again by the same line; `@interrupted` is for a run's interrupted threads
	if (error instanceof DOMException && error.name === "TimeoutError")
		return goesOn(typed[0])
			? stillRunning(
					address,
					"the bench held the verb past its bound without an answer; its work goes on, and the same line joins it",
					[sameLine],
				)
			: stillRunning(
					address,
					"the bench held the verb past its bound without an answer; what it started may still be running",
					["gbench show '@interrupted'", "gbench doctor"],
				);
	if (isCutOff(error))
		return goesOn(typed[0])
			? stillRunning(
					address,
					"the bench ended in the middle of it; what came in is kept, and the same line goes on",
					[sameLine],
				)
			: failed(
					address,
					"the bench is gone: its process ended before it answered; the same line starts it again",
					[sameLine],
				);
	const why = error instanceof Error ? error.message : String(error);
	return failed(address, `the bench is broken: ${why}`, [
		"gbench --stop",
		"gbench",
	]);
}
