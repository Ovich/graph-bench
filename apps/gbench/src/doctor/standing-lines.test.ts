// T131 minor: doctor's store capture line never ends on an empty tail.
import { expect, test } from "bun:test";
import { storeCaptureOf } from "./standing-lines";

test("store capture: on with no hooked server is the line alone, never 'on · '", () => {
	expect(storeCaptureOf("store capture: on", [])).toBe("store capture: on");
	expect(
		storeCaptureOf("store capture: on", [
			{ server: "http://localhost:2024", called: true },
		]),
	).toBe("store capture: on · http://localhost:2024 hooked");
});
