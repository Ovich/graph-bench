// A verb not built yet is refused with its sprint, exit 2 (grounding#D21); a flag typed as a verb is pointed to its flag (v3-F8).
import { expect, test } from "bun:test";

function gbench(...typed: string[]) {
	return Bun.spawnSync(["bun", `${import.meta.dir}/main.ts`, ...typed]);
}

test("a verb of a later sprint says so and exits 2", () => {
	const run = gbench("lab", "r1/call:1", "--as", "first");
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toContain("not yet: sprint 5");
});

test("stop typed as a verb points to --stop", () => {
	const run = gbench("stop");
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toContain("next: gbench --stop");
});
