// The launcher's two messages, spawned under Node with the platform faked by a preload; no binary, no package.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const scratch = mkdtempSync(join(tmpdir(), "gbench-launcher-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

function launchAs(platform: string, arch: string) {
	const fakeMachine = join(scratch, `${platform}-${arch}.cjs`);
	writeFileSync(
		fakeMachine,
		`Object.defineProperty(process, "platform", { value: ${JSON.stringify(platform)} });
Object.defineProperty(process, "arch", { value: ${JSON.stringify(arch)} });`,
	);
	const { GBENCH_BINARY: _, ...environment } = process.env;
	return Bun.spawnSync(
		[
			"node",
			"--require",
			fakeMachine,
			join(import.meta.dir, "gbench.cjs"),
			"--version",
		],
		{ env: environment, windowsHide: true },
	);
}

test("an unsupported machine is told so and the platforms listed, exit 1", () => {
	const run = launchAs("aix", "ppc64");
	expect(run.exitCode).toBe(1);
	expect(run.stderr.toString().trim()).toBe(
		"graph-bench has no binary for aix-ppc64; supported: win32-x64, darwin-x64, darwin-arm64, linux-x64, linux-arm64",
	);
});

test("a machine whose package npm skipped is told to reinstall with optional dependencies, exit 1", () => {
	const run = launchAs("linux", "arm64");
	expect(run.exitCode).toBe(1);
	expect(run.stderr.toString().trim()).toBe(
		"graph-bench: @graph-bench/linux-arm64 is not installed (npm skipped optional dependencies?). Reinstall without --no-optional / --omit=optional.",
	);
});

test("a GBENCH_BINARY that cannot run is named in one line, exit 1, no stack", () => {
	const missing = join(scratch, "no-such-gbench");
	const run = Bun.spawnSync(
		["node", join(import.meta.dir, "gbench.cjs"), "--version"],
		{
			env: { ...process.env, GBENCH_BINARY: missing },
			windowsHide: true,
		},
	);
	expect(run.exitCode).toBe(1);
	expect(run.stderr.toString()).toBe(
		`graph-bench: cannot run ${missing} (set by GBENCH_BINARY): ENOENT\n`,
	);
});
