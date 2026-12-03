import { expect, test } from "bun:test";

test("the shell entry imports", async () => {
	expect((await import("./index")).App).toBeFunction();
});
