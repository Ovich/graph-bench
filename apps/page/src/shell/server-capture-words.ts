// An attached server's capture state in the header, in the words `gbench doctor` prints (field-017#D9).
import type { AgentServerState } from "@graph-bench/contracts";

/** Absent when the instance sent no state (an older one), so the header says nothing rather than guess. */
export function serverCaptureWordsOf(
	server: Pick<AgentServerState, "capture" | "captureReason">,
): string | undefined {
	switch (server.capture) {
		case "active":
			return "capture on";
		case "loaded":
			return "capture loaded, no model call yet";
		case "bypass":
			return `capture bypass: ${server.captureReason ?? "reason unknown"}`;
		case "off":
			return "capture off";
		case undefined:
			return undefined;
	}
}
