// The key a `resend` carries, and the CLI's words on it (key-per-send#1251): read by the CLI from the shell that runs it,
// else from the `.env` the person keeps for the project in the bench's home, out of the repository and of the system's
// environment, which every process reads. Used by the bench for that act only. `ANTHROPIC_*` is the agent's own: never read.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import type { LabSendsWord, SendKey } from "@graph-bench/contracts";

export const BENCH_KEY_VARIABLE = "GBENCH_ANTHROPIC_API_KEY";
export const BENCH_BASE_URL_VARIABLE = "GBENCH_ANTHROPIC_BASE_URL";

type Env = Record<string, string | undefined>;

/** The project's own `.env`, beside its records: the person writes it, the bench only reads it. */
export const keyFileOf = (recordsFolder: string): string =>
	join(recordsFolder, ".env");

/** What a send goes by: this shell where it has the key, else the project's file, its key and base URL alone. */
export function sendEnvOf(env: Env, file: string): Env {
	if (env[BENCH_KEY_VARIABLE]) return env;
	let own: Env;
	try {
		own = parseEnv(readFileSync(file, "utf8")) as Env;
	} catch {
		return env; // no file, or none that can be read
	}
	if (!own[BENCH_KEY_VARIABLE]) return env;
	return {
		[BENCH_KEY_VARIABLE]: own[BENCH_KEY_VARIABLE],
		[BENCH_BASE_URL_VARIABLE]:
			own[BENCH_BASE_URL_VARIABLE] || env[BENCH_BASE_URL_VARIABLE],
	};
}

/** The key and base URL a `resend` carries: only those there are. */
export function sendKeyOf(env: Env): SendKey {
	const apiKey = env[BENCH_KEY_VARIABLE];
	const baseUrl = env[BENCH_BASE_URL_VARIABLE];
	return { ...(apiKey ? { apiKey } : {}), ...(baseUrl ? { baseUrl } : {}) };
}

/** Whether there is a key, for `--json`. */
export const labSendsOf = (env: Env): LabSendsWord =>
	env[BENCH_KEY_VARIABLE] ? "set" : "not set";

/** The brief's and doctor's line, from the CLI's own `labSendsOf`. */
export const sendsLineOf = (
	word: LabSendsWord,
	file = "the project's .env in the bench's home",
): string =>
	word === "set"
		? `lab sends: on (${BENCH_KEY_VARIABLE} is in this shell or in ${file})`
		: `lab sends: off · no ${BENCH_KEY_VARIABLE} in this shell or in ${file}`;

/** Why a send cannot leave, in the bench's words: no key came with it. The key alone decides. */
export const benchKeyMissing = (
	send: SendKey | undefined,
): string | undefined =>
	send?.apiKey
		? undefined
		: `no ${BENCH_KEY_VARIABLE}, in this shell or in the project's .env in the bench's home`;

/** The key is the person's to set, never the agent's. */
export const KEY_HINT = `hint: the person writes ${BENCH_KEY_VARIABLE}=<their key> in that file themselves; gbench doctor's last line says where it is`;
