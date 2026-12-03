import { expect, test } from "bun:test";

test("the langgraph entry imports", async () => {
	expect(await import("./index")).toBeDefined();
});
