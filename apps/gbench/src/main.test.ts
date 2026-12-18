// A flag typed as a verb is pointed to its flag (v3-F8).
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

test("a verb's own --version is the verb's, never the bench's number", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-version-"));
	const said = (...typed: string[]) =>
		Bun.spawnSync(["bun", `${import.meta.dir}/main.ts`, ...typed], {
			windowsHide: true,
			cwd: home,
			env: { ...process.env, GBENCH_HOME: home, GBENCH_NO_HUB: "1" },
		}).stdout.toString();
	const rated = said("rates", "nograph", "--version", "abc1234");
	said("--stop");
	expect(rated).not.toContain(`gbench ${rootPackage.version}`);
	expect(rated).toContain("nograph");
});

test("run-config#1254: stdin is read once; two - sources in one command are refused, exit 2", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-stdin-"));
	const run = Bun.spawnSync(
		[
			"bun",
			`${import.meta.dir}/main.ts`,
			"run",
			"g",
			"--input",
			"-",
			"--config-file",
			"-",
		],
		{
			windowsHide: true,
			env: { ...process.env, GBENCH_HOME: home, GBENCH_NO_HUB: "1" },
		},
	);
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toContain("stdin (-) can be read once");
});

test("from-request#1255: --from-request - counts as a stdin reader", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-stdin-"));
	const run = Bun.spawnSync(
		[
			"bun",
			`${import.meta.dir}/main.ts`,
			"lab",
			"-",
			"--from-request",
			"-",
			"--as",
			"app",
		],
		{
			windowsHide: true,
			env: { ...process.env, GBENCH_HOME: home, GBENCH_NO_HUB: "1" },
		},
	);
	expect(run.exitCode).toBe(2);
	expect(run.stdout.toString()).toContain(
		"stdin (-) can be read once; given to --from-request",
	);
});
