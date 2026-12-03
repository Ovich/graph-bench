// A verb not built yet is refused with its sprint, exit 2 (grounding#D21).
import { expect, test } from "bun:test";

test("a verb of a later sprint says so and exits 2", () => {
	const run = Bun.spawnSync([
		"bun",
		`${import.meta.dir}/main.ts`,
		"attach",
		"http://localhost:2024",
	]);
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toContain("not yet: sprint 2");
});
