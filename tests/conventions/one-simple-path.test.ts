// T15, one simple path: what the agent reads is what it can run. Help's example names follow the skill's naming rule
// (three words or more), the README pins this version, printed command lines take the form the agent invoked gbench
// with, and a command run outside any project is refused with the line that helps.
import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
	invokedCommand,
	invokedLine,
} from "../../apps/gbench/src/lib/command-lines";
import { localTimeText } from "../../apps/gbench/src/lib/local-time";
import {
	parseCommand,
	verbHelpText,
} from "../../apps/gbench/src/lib/verb-table";
import { GBENCH_VERSION } from "../../apps/gbench/src/lib/version";
import { dollarsText } from "../../packages/contracts";

const repoRoot = resolve(import.meta.dir, "../..");

test("start --help's example questions are named in three words or more", () => {
	const command = parseCommand(["start"]);
	if ("refused" in command) throw new Error(command.refused);
	const help = verbHelpText(command.entry);
	const under = help.slice(
		help.indexOf("    better:"),
		help.indexOf("    read:"),
	);
	const names = [...under.matchAll(/^ {6}([a-z][a-z -]*):/gm)].map(
		([, name]) => name as string,
	);
	expect(names.length).toBe(6);
	for (const name of names)
		expect(name.split(" ").length).toBeGreaterThanOrEqual(3);
});

test("the README pins this version", () => {
	const pins = [
		...readFileSync(join(repoRoot, "README.md"), "utf8").matchAll(
			/graph-bench@(\d+\.\d+\.\d+)/g,
		),
	];
	expect(pins.length).toBeGreaterThan(0);
	for (const [, version] of pins) expect(version).toBe(GBENCH_VERSION);
});

test("next:, ask: and fill: lines take the form gbench was invoked with: npx, the dev shim, or gbench on PATH", () => {
	expect(invokedCommand({ npm_command: "exec" })).toBe(
		`npx -y graph-bench@${GBENCH_VERSION}`,
	);
	expect(invokedCommand({ GBENCH_BUILD: "abc" })).toBe("gbench-dev");
	expect(invokedCommand({})).toBe("gbench");
	const npx = invokedCommand({ npm_command: "exec" });
	expect(invokedLine("next: gbench show intake", npx)).toBe(
		`next: ${npx} show intake`,
	);
	expect(
		invokedLine("  ask: gbench budget <dollars> --ok '<their words>'", npx),
	).toBe(`  ask: ${npx} budget <dollars> --ok '<their words>'`);
	expect(invokedLine("gbench start experiments/intake.yaml", npx)).toBe(
		`${npx} start experiments/intake.yaml`,
	);
	// an address or a word inside a sentence is left as it is
	expect(invokedLine("address: gbench://p/g/r1", npx)).toBe(
		"address: gbench://p/g/r1",
	);
});

test("from the CLI: in the temp folder, no project: refused with the line that lists the projects; printed in the invoked form", async () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-outside-home-"));
	const { GBENCH_ANTHROPIC_API_KEY, ...inherited } = process.env;
	const verb = Bun.spawn(
		["bun", "--no-env-file", join(repoRoot, "apps/gbench/src/main.ts"), "show"],
		{
			// the temp folder itself, as a command run from %TEMP% by mistake
			cwd: tmpdir(),
			windowsHide: true,
			env: {
				...inherited,
				HOME: home,
				USERPROFILE: home,
				GBENCH_HOME: join(home, ".graph-bench"),
				GBENCH_NO_HUB: "1",
				GBENCH_NO_DISCOVER: "1",
				npm_command: "exec",
			},
			stdout: "pipe",
			stderr: "pipe",
		},
	);
	const [out, code] = await Promise.all([
		new Response(verb.stdout).text(),
		verb.exited,
	]);
	expect(code).toBe(2);
	expect(out).toContain("no project here:");
	expect(out).toContain(`next: npx -y graph-bench@${GBENCH_VERSION} projects`);
}, 60_000);

test("money with sensible precision, the same on the page and in the CLI; moments in local time", async () => {
	expect([4e-7, 0.00043, 0.0011, 0.012, 25.8].map(dollarsText)).toEqual([
		"< $0.0001",
		"$0.00043",
		"$0.0011",
		"$0.012",
		"$25.80",
	]);
	const at = "2026-12-22T01:20:00.000Z";
	const local = new Date(at);
	const two = (n: number) => String(n).padStart(2, "0");
	expect(localTimeText(at)).toBe(
		`${local.getFullYear()}-${two(local.getMonth() + 1)}-${two(local.getDate())} ${two(local.getHours())}:${two(local.getMinutes())}`,
	);
	expect(localTimeText("not a date")).toBe("not a date");
});
