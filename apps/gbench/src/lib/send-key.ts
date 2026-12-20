// The key a `resend` carries from the shell that runs it, and the CLI's words on it (key-per-send#1251): read by the
// CLI from its own environment, used by the bench for that act only. `ANTHROPIC_*` is the agent's own: never read.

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

/** Whether this shell has the key, for `--json`. */
export const labSendsOf = (env: Env): LabSendsWord =>
	env[BENCH_KEY_VARIABLE] ? "set" : "not set";

/** The brief's and doctor's line, from the CLI's own `labSendsOf`. */
export const sendsLineOf = (word: LabSendsWord): string =>
	word === "set"
		? `lab sends: on (this shell has ${BENCH_KEY_VARIABLE})`
		: `lab sends: off · no ${BENCH_KEY_VARIABLE} in this shell`;

/** Why a send cannot leave, in the bench's words: no key came from the shell running it. The key alone decides. */
export const benchKeyMissing = (
	send: SendKey | undefined,
	verb = "resend",
): string | undefined =>
	send?.apiKey
		? undefined
		: `no ${BENCH_KEY_VARIABLE} in this shell (the one running gbench ${verb})`;

/** The key is the person's to set, never the agent's. */
export const KEY_HINT = `hint: the person sets ${BENCH_KEY_VARIABLE} in their shell`;
