// Where the bench's own sends go, and with which key (experience-fixes#D25, key-per-send#1251): the key and base URL
// come with each `resend` from the shell that runs it (`lib/send-key.ts`); the bench reads no environment for them.

import type { SendKey } from "@graph-bench/contracts";
import { BENCH_KEY_VARIABLE } from "../lib/send-key";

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
