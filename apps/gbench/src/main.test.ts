// A flag typed as a verb is pointed to its flag (v3-F8).
import { expect, test } from "bun:test";

function gbench(...typed: string[]) {
	return Bun.spawnSync(["bun", `${import.meta.dir}/main.ts`, ...typed], {
		windowsHide: true,
	});
}

test("stop typed as a verb points to --stop", () => {
	const run = gbench("stop");
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toContain("next: gbench --stop");
});
