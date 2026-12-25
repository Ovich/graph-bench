// T139: the invoke line records the invoke's own recursion limit, top-level config, never a configurable key.
import { expect, test } from "bun:test";
import { recursionLimitOf } from "./node/store-capture.mjs";

test("T139: an invoke's recursionLimit is recorded, as a server run's recursion_limit is; none when it gave none", () => {
	expect(recursionLimitOf({ recursionLimit: 60 })).toBe(60);
	expect(recursionLimitOf({ recursion_limit: 40 })).toBe(40);
	expect(recursionLimitOf({})).toBeUndefined();
	expect(recursionLimitOf(undefined)).toBeUndefined();
	expect(recursionLimitOf({ recursionLimit: "60" })).toBeUndefined();
});
