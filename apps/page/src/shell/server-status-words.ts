// What the sidebar says under each server and under the servers (field-019#D5, D7, prototype `capture-status`,
// `sends-status`, `attach-source`): served values in words; nothing is decided here.
import type { AgentServerState, LabSends } from "@graph-bench/contracts";
import { localTimeOf } from "../lib/local-time";
import { serverCaptureWordsOf } from "./server-capture-words";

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

/** The capture state's words, with the way to turn capture on when it is off; undefined when the instance sent no state. */
export function captureStatusWordsOf(
	server: Pick<AgentServerState, "capture" | "captureReason">,
): string | undefined {
	const words = serverCaptureWordsOf(server);
	return words && server.capture === "off"
		? `${words} · ask your agent to turn it on`
		: words;
}

/** `lab sends on`, or `lab sends off · <reason>`; undefined when the instance sent none. */
export function sendsStatusWordsOf(
	sends: LabSends | undefined,
): string | undefined {
	if (!sends) return undefined;
	return sends.available
		? "lab sends on"
		: `lab sends off · ${sends.reason ?? "no reason given"}`;
}
