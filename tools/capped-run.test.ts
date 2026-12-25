// tools/capped-run.mjs: a tree over the cap is killed and said so; under it, the command's exit code and its peak.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const cappedRun = resolve(import.meta.dir, "capped-run.mjs");
const nodeBin = "node";

function runCapped(capMB: number, script: string) {
	const ran = spawnSync(
		nodeBin,
		[cappedRun, "--memory-mb", String(capMB), nodeBin, "-e", script],
		{ encoding: "utf8", timeout: 60_000, windowsHide: true },
	);
	return { status: ran.status, said: ran.stderr };
}

// A grandchild grows, so the cap is the tree's and not the started process's alone.
const grandchildGrowing = `require("child_process").spawn(process.execPath, ["-e", "const kept = []; setInterval(() => kept.push(Buffer.alloc(50e6, 1)), 20)"], { stdio: "inherit" })`;

test(
	"a grandchild growing past the cap is killed, the run says so and exits 137",
	() => {
		const { status, said } = runCapped(300, grandchildGrowing);
		expect(said).toContain("killed at the 300 MB cap: node -e");
		expect(status).toBe(137);
	},
	{ timeout: 60_000 },
);

test(
	"under the cap the command's own exit code comes back with the tree's peak",
	() => {
		const { status, said } = runCapped(2000, "process.exit(3)");
		expect(said).toMatch(/capped-run: peak \d+ MB .*\(cap 2000 MB\)/);
		expect(said).not.toContain("killed at");
		expect(status).toBe(3);
	},
	{ timeout: 60_000 },
);

// A detached server the command leaves behind, its parent gone: still the run's, listed and stopped.
const detachedLeftBehind = `require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"], { detached: true, stdio: "ignore" }).unref(); setTimeout(() => process.exit(4), 500)`;

test(
	"a detached process the command leaves running is listed and stopped; the command's exit code stays",
	() => {
		const { status, said } = runCapped(2000, detachedLeftBehind);
		expect(said).toContain(
			"1 process(es) left running by the command, now stopped:",
		);
		expect(said).toContain("setTimeout(() => {}, 60000)");
		expect(status).toBe(4);
	},
	{ timeout: 60_000 },
);

// A process still ending as the command exits (a stop it sent, not yet landed) is no leftover.
const endingJustAfter = `require("child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 400)"], { detached: true, stdio: "ignore" }).unref(); setTimeout(() => process.exit(0), 100)`;

test(
	"a process that ends within the 1 s grace after the command is not listed as left running",
	() => {
		const { status, said } = runCapped(2000, endingJustAfter);
		expect(said).not.toContain("left running by the command");
		expect(status).toBe(0);
	},
	{ timeout: 60_000 },
);
