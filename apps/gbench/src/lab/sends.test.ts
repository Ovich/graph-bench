// field-019#D5: whether lab sends are available is read from the bench's own variable only.
import { afterEach, expect, test } from "bun:test";
import { BENCH_KEY_VARIABLE, sendsOf, sendsWords } from "./anthropic-endpoint";

const held = process.env[BENCH_KEY_VARIABLE];
afterEach(() => {
	if (held === undefined) delete process.env[BENCH_KEY_VARIABLE];
	else process.env[BENCH_KEY_VARIABLE] = held;
});

test("sends are on with the bench's variable set and off with the existing words without it", () => {
	process.env[BENCH_KEY_VARIABLE] = "placeholder-not-a-key";
	expect(sendsOf()).toEqual({ available: true, reason: null });
	expect(sendsWords(sendsOf())).toBe("lab sends: on");
	delete process.env[BENCH_KEY_VARIABLE];
	const off = sendsOf();
	expect(off.available).toBe(false);
	expect(off.reason).toBe(
		`no ${BENCH_KEY_VARIABLE} in the environment of the shell that started the bench`,
	);
	expect(sendsWords(off)).toBe(`lab sends: off · ${off.reason}`);
});
