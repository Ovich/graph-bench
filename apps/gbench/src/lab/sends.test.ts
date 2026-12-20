// key-per-send#1251: the key comes with each send from the shell running it; the bench reads no environment for it.
import { expect, test } from "bun:test";
import {
	BENCH_BASE_URL_VARIABLE,
	BENCH_KEY_VARIABLE,
	benchKeyMissing,
	labSendsOf,
	sendKeyOf,
	sendsLineOf,
} from "../lib/send-key";
import { benchAnthropicEndpoint } from "./anthropic-endpoint";

test("a shell carries only the key and base URL it has", () => {
	expect(
		sendKeyOf({
			[BENCH_KEY_VARIABLE]: "stub-not-a-key",
			[BENCH_BASE_URL_VARIABLE]: "http://127.0.0.1:9",
		}),
	).toEqual({ apiKey: "stub-not-a-key", baseUrl: "http://127.0.0.1:9" });
	expect(sendKeyOf({})).toEqual({});
});

test("a send uses the act's key only, whatever the bench's own environment holds", () => {
	const held = process.env[BENCH_KEY_VARIABLE];
	process.env[BENCH_KEY_VARIABLE] = "bench-env-not-used";
	try {
		expect(benchAnthropicEndpoint({ apiKey: "stub-not-a-key" })).toEqual({
			apiKey: "stub-not-a-key",
		});
		expect(benchAnthropicEndpoint(undefined)).toEqual({});
		expect(benchKeyMissing(undefined)).toBeDefined();
	} finally {
		if (held === undefined) delete process.env[BENCH_KEY_VARIABLE];
		else process.env[BENCH_KEY_VARIABLE] = held;
	}
});

test("the key alone decides: no key, an empty send or a base URL alone is refused in the shell's words", () => {
	const words = `no ${BENCH_KEY_VARIABLE} in this shell (the one running gbench resend)`;
	expect(benchKeyMissing(undefined)).toBe(words);
	expect(benchKeyMissing({})).toBe(words);
	expect(benchKeyMissing({ baseUrl: "http://127.0.0.1:9" })).toBe(words);
	expect(benchKeyMissing({ apiKey: "stub-not-a-key" })).toBeUndefined();
});

test("the brief's and doctor's line, from this shell's environment", () => {
	expect(labSendsOf({ [BENCH_KEY_VARIABLE]: "stub-not-a-key" })).toBe("set");
	expect(labSendsOf({})).toBe("not set");
	expect(sendsLineOf("set")).toBe(
		`lab sends: on (this shell has ${BENCH_KEY_VARIABLE})`,
	);
	expect(sendsLineOf("not set")).toBe(
		`lab sends: off · no ${BENCH_KEY_VARIABLE} in this shell`,
	);
});
