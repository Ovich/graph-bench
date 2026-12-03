import { expect, test } from "bun:test";

test("gbench's entry runs", () => {
	const run = Bun.spawnSync(["bun", `${import.meta.dir}/main.ts`]);
	expect(run.exitCode).toBe(0);
});
