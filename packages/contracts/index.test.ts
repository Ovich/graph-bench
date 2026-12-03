import { expect, test } from "bun:test";

test("the contracts entry imports", async () => {
	expect(await import("./index")).toBeDefined();
});
