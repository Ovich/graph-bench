// The script host: one process answers every script of a line; an edited script is loaded again; a script past its time
// ends the host and the next call starts another.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { probeScript, runScript, type ScriptInputAsked } from "./check-scripts";
import { processIsAlive } from "./process-alive";
import { askHost, hostsStarted } from "./script-host";
import { selfCommand } from "./self-command";

const folder = mkdtempSync(join(tmpdir(), "gbench-script-host-"));
const self = selfCommand();
const input = (arg: string): ScriptInputAsked => ({
	nodes: [{ node: "write", output: "out" }],
	sources: null,
	arg,
	wanted: "*",
});

test("many scripts, many calls, one host; an edit is seen at once", () => {
	const before = hostsStarted();
	const files = ["a", "b", "c"].map((name) => {
		const file = join(folder, `${name}.mjs`);
		writeFileSync(file, `export default ({ arg }) => "${name}:" + arg;`);
		return file;
	});
	for (const file of files) {
		expect(probeScript(file, self)).toEqual({ answers: true, nodes: null });
		expect(runScript(file, [input("1"), input("2")], self)).toEqual({
			answers: [`${file.slice(-5, -4)}:1`, `${file.slice(-5, -4)}:2`],
		});
	}
	const [first] = files as [string];
	writeFileSync(first, `export default ({ arg }) => "edited:" + arg;`);
	expect(runScript(first, [input("1")], self)).toEqual({
		answers: ["edited:1"],
	});
	// one, or none where another test's host was still there
	expect(hostsStarted() - before).toBeLessThanOrEqual(1);
}, 30_000);

test("a script past its time ends the host, said; the next call starts another", () => {
	const stuck = join(folder, "stuck.mjs");
	writeFileSync(stuck, "export default () => { for (;;) {} };");
	expect(askHost(self, stuck, JSON.stringify([input("1")]), 1_500)).toEqual({
		failed: "took over 2 s",
	});
	const before = hostsStarted();
	const fine = join(folder, "fine.mjs");
	writeFileSync(fine, "export default () => 7;");
	expect(runScript(fine, [input("1")], self)).toEqual({ answers: [7] });
	expect(hostsStarted() - before).toBe(1);
}, 30_000);

test("T104 M2: the host ends with the bench that started it, at once, never left running past it", async () => {
	// the host's script says its own pid; the bench, a process of its own, asks it once and ends
	const pidScript = join(folder, "pid.mjs");
	writeFileSync(pidScript, "export default () => process.pid;");
	const bench = join(folder, "bench.ts");
	writeFileSync(
		bench,
		`import { runScript } from ${JSON.stringify(join(import.meta.dir, "check-scripts.ts"))};
import { selfCommand } from ${JSON.stringify(join(import.meta.dir, "self-command.ts"))};
const ran = runScript(${JSON.stringify(pidScript)}, [${JSON.stringify(input("1"))}], selfCommand());
console.log(JSON.stringify(ran));`,
	);
	const run = Bun.spawnSync([process.execPath, "--no-env-file", bench], {
		windowsHide: true,
	});
	const { answers } = JSON.parse(run.stdout.toString()) as {
		answers: number[];
	};
	const hostPid = answers[0] as number;
	expect(hostPid).toBeGreaterThan(0);
	// the polls looked at the bench's pid only every second or more: on macOS the host outlived the tests
	const deadline = Date.now() + 500;
	while (processIsAlive(hostPid) && Date.now() < deadline) await Bun.sleep(20);
	expect(processIsAlive(hostPid)).toBe(false);
}, 30_000);
