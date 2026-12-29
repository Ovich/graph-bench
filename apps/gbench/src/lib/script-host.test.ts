// The script host: one process answers every script of a line; an edited script is loaded again; a script past its time
// ends the host and the next call starts another.
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scriptMarkOf } from "../records/project-scripts";
import {
	probeScript,
	runScript,
	runScriptAside,
	type ScriptInputAsked,
} from "./check-scripts";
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

test("a file a script imports is part of it, beside it or in another folder: edited alone, the script answers anew and its mark is another", () => {
	const at = join(folder, "readers");
	mkdirSync(join(folder, "shared"), { recursive: true });
	mkdirSync(at, { recursive: true });
	const helper = join(folder, "shared", "words.mjs");
	const own = join(at, "own.mjs");
	writeFileSync(helper, 'export const word = "before";');
	writeFileSync(
		own,
		'import { word } from "../shared/words.mjs";\nexport default () => word;',
	);
	expect(runScript(own, [input("1")], self)).toEqual({ answers: ["before"] });
	const mark = scriptMarkOf(own);
	writeFileSync(helper, 'export const word = "after";');
	expect(runScript(own, [input("1")], self)).toEqual({ answers: ["after"] });
	expect(scriptMarkOf(own)).not.toBe(mark as string);
	// named without its extension, it is the same file
	const short = join(at, "short.mjs");
	writeFileSync(
		short,
		'import { word } from "../shared/words";\nexport default () => word;',
	);
	expect(runScript(short, [input("1")], self)).toEqual({ answers: ["after"] });
	const shortMark = scriptMarkOf(short);
	writeFileSync(helper, 'export const word = "later";');
	expect(runScript(short, [input("1")], self)).toEqual({ answers: ["later"] });
	expect(scriptMarkOf(short)).not.toBe(shortMark as string);
	// one that imports nothing keeps the mark of its own bytes: what was judged through it stands
	const text = "export default () => 1;";
	const alone = join(at, "alone.mjs");
	writeFileSync(alone, text);
	expect(scriptMarkOf(alone)).toBe(
		createHash("sha256").update(text).digest("hex").slice(0, 8),
	);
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

test("F19: a script asked for the page holds nothing up: the bench goes on, and a command's script answers beside it", async () => {
	const slow = join(folder, "slow.mjs");
	writeFileSync(
		slow,
		"export default async () => { await new Promise((done) => setTimeout(done, 1500)); return 'slow'; };",
	);
	const quick = join(folder, "quick.mjs");
	writeFileSync(quick, "export default () => 'quick';");
	// the command's host up before: its start is no part of what is measured
	runScript(quick, [input("0")], self);
	let ticks = 0;
	const ticking = setInterval(() => ticks++, 20);
	const asked = runScriptAside(slow, [input("1")], self, 10_000);
	await Bun.sleep(300);
	const since = performance.now();
	expect(runScript(quick, [input("1")], self)).toEqual({ answers: ["quick"] });
	expect(performance.now() - since).toBeLessThan(1_000);
	expect(await asked).toEqual({ answers: ["slow"] });
	clearInterval(ticking);
	expect(ticks).toBeGreaterThan(20);
	// kept: the same asked again, by either, runs nothing
	const again = performance.now();
	expect(runScript(slow, [input("1")], self)).toEqual({ answers: ["slow"] });
	expect(performance.now() - again).toBeLessThan(500);
}, 30_000);

test("F19: two of them asked at once each have their own answer; one past its time says so, the next is answered", async () => {
	const echo = join(folder, "echo.mjs");
	writeFileSync(
		echo,
		"export default ({ arg }) => { if (arg === 'stuck') for (;;) {} return arg; };",
	);
	const [one, two] = await Promise.all([
		runScriptAside(echo, [input("one")], self, 10_000),
		runScriptAside(echo, [input("two")], self, 10_000),
	]);
	expect([one, two]).toEqual([{ answers: ["one"] }, { answers: ["two"] }]);
	expect(await runScriptAside(echo, [input("stuck")], self, 1_000)).toEqual({
		failed: "failed: took over 1 s",
	});
	expect(await runScriptAside(echo, [input("after")], self, 10_000)).toEqual({
		answers: ["after"],
	});
}, 30_000);
