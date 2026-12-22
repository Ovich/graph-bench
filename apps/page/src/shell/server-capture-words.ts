// An attached server's capture state in the header, in the words `gbench doctor` and bare `gbench` print (field-017#D9;
// SH3-13: the one source is the contracts').
import { type AgentServerState, captureWordsOf } from "@graph-bench/contracts";

/** Absent when the instance sent no state (an older one), so the header says nothing rather than guess. */
export function serverCaptureWordsOf(
	server: Pick<AgentServerState, "capture" | "captureReason">,
): string | undefined {
	return server.capture === undefined
		? undefined
		: captureWordsOf(server.capture, server.captureReason);
}
