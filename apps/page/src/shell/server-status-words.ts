// What the sidebar says under each server (field-019#D5, D7, prototype `capture-status`, `attach-source`): served
// values in words; nothing is decided here.
import { type AgentServerState, captureWordsOf } from "@graph-bench/contracts";
import { localTimeOf } from "../lib/local-time";

const ATTACHED_BY_WORDS: Record<
	NonNullable<AgentServerState["attachedBy"]>,
	string
> = {
	argument: "the URL the bench was started with",
	probe: "the start probe",
	attach: "your agent",
};

/** `attached 09:58 by the start probe`; a row from before 0.1.9 kept neither. */
export function attachSourceWordsOf(
	server: Pick<AgentServerState, "attachedAt" | "attachedBy">,
): string {
	if (!server.attachedAt || !server.attachedBy) return "attached before 0.1.9";
	return `attached ${localTimeOf(server.attachedAt, "minutes")} by ${ATTACHED_BY_WORDS[server.attachedBy]}`;
}

/** The capture state in the words `gbench doctor` and bare `gbench` print (field-017#D9; SH3-13: the one source is the
 * contracts'); undefined when the instance sent no state (an older one), so the header says nothing rather than guess. */
export function captureStatusWordsOf(
	server: Pick<AgentServerState, "capture" | "captureReason">,
): string | undefined {
	return server.capture === undefined
		? undefined
		: captureWordsOf(server.capture, server.captureReason);
}
