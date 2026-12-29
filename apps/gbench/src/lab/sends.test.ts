// key-per-send#1251: the key comes with each send from the shell running it; the bench reads no environment for it.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
	BENCH_BASE_URL_VARIABLE,
	BENCH_KEY_VARIABLE,
	benchKeyMissing,
	keyFileOf,
	labSendsOf,
	sendEnvOf,
	sendKeyOf,
	sendsLineOf,
} from "../lib/send-key";
import { Records } from "../records";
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
	const words = `no ${BENCH_KEY_VARIABLE}, in this shell or in the project's .env in the bench's home`;
	expect(benchKeyMissing(undefined)).toBe(words);
	expect(benchKeyMissing({})).toBe(words);
	expect(benchKeyMissing({ baseUrl: "http://127.0.0.1:9" })).toBe(words);
	expect(benchKeyMissing({ apiKey: "stub-not-a-key" })).toBeUndefined();
});

test("the project's own .env is read where the shell has no key: its key and base URL alone, at each send; the shell's goes first", () => {
	const file = keyFileOf(mkdtempSync(join(tmpdir(), "gbench-key-")));
	expect(sendKeyOf(sendEnvOf({}, file))).toEqual({});
	writeFileSync(
		file,
		`# mine\r\n${BENCH_KEY_VARIABLE}="stub-in-file" # for labs\r\nOTHER=x\r\n`,
	);
	expect(sendEnvOf({ OTHER: "y" }, file)).toEqual({
		[BENCH_KEY_VARIABLE]: "stub-in-file",
		[BENCH_BASE_URL_VARIABLE]: undefined,
	});
	expect(sendKeyOf(sendEnvOf({}, file))).toEqual({ apiKey: "stub-in-file" });
	expect(
		sendKeyOf(sendEnvOf({ [BENCH_KEY_VARIABLE]: "stub-in-shell" }, file)),
	).toEqual({ apiKey: "stub-in-shell" });
	// a project's folder with nothing else in it is no longer an empty one, which the bench clears away
	expect(Records.holdsNothingAt(dirname(file))).toBe(false);
	writeFileSync(file, `${BENCH_KEY_VARIABLE}=\n`);
	expect(sendKeyOf(sendEnvOf({}, file))).toEqual({});
});

test("the brief's and doctor's line, with the file the key may stand in", () => {
	expect(labSendsOf({ [BENCH_KEY_VARIABLE]: "stub-not-a-key" })).toBe("set");
	expect(labSendsOf({})).toBe("not set");
	expect(sendsLineOf("set", "/p/.env")).toBe(
		`lab sends: on (${BENCH_KEY_VARIABLE} is in this shell or in /p/.env)`,
	);
	expect(sendsLineOf("not set", "/p/.env")).toBe(
		`lab sends: off · no ${BENCH_KEY_VARIABLE} in this shell or in /p/.env`,
	);
});
