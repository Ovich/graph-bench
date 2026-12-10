// Where the bench's own sends go, and with which key (experience-fixes#D25): under the bench's own names, read from
// the instance's environment at each send. `ANTHROPIC_*` in an agent's shell is taken by the agent itself, so the
// bench never reads it: no fallback.

import type { LabSends } from "@graph-bench/contracts";

export const BENCH_KEY_VARIABLE = "GBENCH_ANTHROPIC_API_KEY";
export const BENCH_BASE_URL_VARIABLE = "GBENCH_ANTHROPIC_BASE_URL";

/** The key and the base URL a send passes to the client; the URL absent means Anthropic's own. */
export function benchAnthropicEndpoint(): {
	apiKey?: string;
	baseUrl?: string;
} {
	const apiKey = process.env[BENCH_KEY_VARIABLE];
	const baseUrl = process.env[BENCH_BASE_URL_VARIABLE];
	return { ...(apiKey ? { apiKey } : {}), ...(baseUrl ? { baseUrl } : {}) };
}

/** Whether a send can leave, and the words saying why not when it cannot (field-019#D5): read from this process's environment only. */
export function sendsOf(): LabSends {
	const reason = benchKeyMissing();
	return { available: reason === undefined, reason: reason ?? null };
}

/** `lab sends: on`, or `lab sends: off · <why>` (field-019#D5, US5). */
export const sendsWords = (sends: LabSends): string =>
	sends.available ? "lab sends: on" : `lab sends: off · ${sends.reason}`;

/** Why a send cannot leave, in the bench's words, when no key is in the instance's environment (§6); undefined when one is. */
export function benchKeyMissing(): string | undefined {
	return process.env[BENCH_KEY_VARIABLE]
		? undefined
		: `no ${BENCH_KEY_VARIABLE} in the environment of the shell that started the bench`;
}
