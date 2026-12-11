// Where the bench's own sends go, and with which key (experience-fixes#D25, key-per-send#1251): the key and base URL
// come with each `resend` from the shell that runs it, under the bench's own names; the bench reads no environment for
// them. `ANTHROPIC_*` in an agent's shell is taken by the agent itself, so the bench never reads it: no fallback.

import type { LabSendsWord, SendKey } from "@graph-bench/contracts";

export const BENCH_KEY_VARIABLE = "GBENCH_ANTHROPIC_API_KEY";
export const BENCH_BASE_URL_VARIABLE = "GBENCH_ANTHROPIC_BASE_URL";

type Env = Record<string, string | undefined>;

/** The key and base URL a shell carries to its `resend`: only those it has. */
export function sendKeyOf(env: Env): SendKey {
	const apiKey = env[BENCH_KEY_VARIABLE];
	const baseUrl = env[BENCH_BASE_URL_VARIABLE];
	return { ...(apiKey ? { apiKey } : {}), ...(baseUrl ? { baseUrl } : {}) };
}

/** The key and base URL a send passes to the client: the act's own, the URL absent meaning Anthropic's. */
export function benchAnthropicEndpoint(send: SendKey | undefined): SendKey {
	return {
		...(send?.apiKey ? { apiKey: send.apiKey } : {}),
		...(send?.baseUrl ? { baseUrl: send.baseUrl } : {}),
	};
}

/** Why a send cannot leave, in the bench's words: no key came from the shell running it. The key alone decides. */
export function benchKeyMissing(send: SendKey | undefined): string | undefined {
	return send?.apiKey
		? undefined
		: `no ${BENCH_KEY_VARIABLE} in this shell (the one running gbench resend)`;
}

/** Whether this shell has the key, for `--json` (key-per-send#1251). */
export const labSendsOf = (env: Env): LabSendsWord =>
	env[BENCH_KEY_VARIABLE] ? "set" : "not set";

/** The brief's and doctor's line, from the CLI's own `labSendsOf` (key-per-send#1251). */
export const sendsLineOf = (word: LabSendsWord): string =>
	word === "set"
		? `lab sends: on (this shell has ${BENCH_KEY_VARIABLE})`
		: `lab sends: off · no ${BENCH_KEY_VARIABLE} in this shell`;
