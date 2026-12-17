import { describe, expect, test } from "bun:test";
import { discoveryOff } from "./consts";

describe("GBENCH_NO_DISCOVER", () => {
	test("set: no default address is tried by itself", () => {
		expect(discoveryOff({ GBENCH_NO_DISCOVER: "1" })).toBe(true);
	});
	test("unset: the default addresses are tried as before", () => {
		expect(discoveryOff({})).toBe(false);
	});
});
