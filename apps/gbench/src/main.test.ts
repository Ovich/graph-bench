// A flag typed as a verb is pointed to its flag (v3-F8).
import { expect, test } from "bun:test";
// RELEASING.md: a release bumps only the root package.json's version
import rootPackage from "../../../package.json" with { type: "json" };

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

test("--version and -v print gbench's version, in text and --json", () => {
	for (const flag of ["--version", "-v"]) {
		const text = gbench(flag);
		expect(text.exitCode).toBe(0);
		expect(text.stdout.toString()).toContain(`gbench ${rootPackage.version}`);
		const asJson = gbench(flag, "--json");
		expect(asJson.exitCode).toBe(0);
		expect(JSON.parse(asJson.stdout.toString())).toMatchObject({
			kind: "version",
			data: { version: rootPackage.version },
			next: [],
		});
	}
});
