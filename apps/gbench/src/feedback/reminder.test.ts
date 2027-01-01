// The line that reminds of `gbench feedback`: at the two moments it stands for, once an hour a project.
import { beforeEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExitCode, VerbAnswer } from "@graph-bench/contracts";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { linesByKind } from "../lib/cli-output";
import { NO_ENV_FILE } from "../lib/self-command";
import { Records } from "../records";
import { withReminder } from "./reminder";

const home = useScratchBenchHome();
const recordsFolder = mkdtempSync(join(tmpdir(), "gbench-reminder-"));
beforeEach(() => {
	rmSync(recordsFolder, { recursive: true });
	mkdirSync(recordsFolder);
});

const answered = (kind: string, exit: ExitCode = 0): VerbAnswer => ({
	kind,
	address: "gbench://shop",
	text: "done",
	data: {},
	truncated: false,
	next: ["gbench show"],
	exit,
});
const ran = (
	command: string,
	exit: number,
	by?: "panel",
	folder = recordsFolder,
) =>
	Records.keepCommand(folder, {
		command,
		exit,
		output: "x".repeat(300),
		address: "",
		isAct: false,
		...(by && { by }),
	});
const hintOf = (answer: VerbAnswer, typed: string[], now?: number) => {
	const given = withReminder(answer, typed, recordsFolder, now);
	const { hint, next } = linesByKind(given, typed);
	expect(next).toEqual(["gbench show"]);
	return hint[0];
};

test("an experiment that ends reminds of it, one not done, refused or only asked about does not", () => {
	for (const exit of [1, 2, 3] as const)
		expect(hintOf(answered("finish", exit), ["finish"])).toBeUndefined();
	expect(hintOf(answered("help"), ["finish", "--help"])).toBeUndefined();
	expect(hintOf(answered("finish"), ["finish", "v3", "--confirm"])).toStartWith(
		'did gbench itself get in your way, or could it do better? gbench feedback "<',
	);
});

test("a command that works after the same verb failed twice says how many tries it took", () => {
	ran("gbench case a=support/r1", 2);
	expect(hintOf(answered("case"), ["case"])).toBeUndefined();
	ran("gbench case --help", 0);
	ran("gbench judge", 2, "panel");
	ran("gbench case a=support/r1", 1);
	expect(hintOf(answered("case", 2), ["case"])).toBeUndefined();
	expect(hintOf(answered("show"), ["show"])).toBeUndefined();
	expect(hintOf(answered("case"), ["case"])).toBe(
		'that took 3 tries. What would have helped? gbench feedback "<…>" --kind friction. Nothing to say: go on.',
	);
});

test("one that worked in between, or failures of an hour ago, are no reason", () => {
	ran("gbench case a=support/r1", 2);
	ran("gbench case a=support/r1", 2);
	const later = Date.now() + 61 * 60_000;
	expect(hintOf(answered("case"), ["case"], later)).toBeUndefined();
	ran("gbench case b=support/r1", 0);
	expect(hintOf(answered("case"), ["case"])).toBeUndefined();
});

test("once an hour a project, whichever the moment", () => {
	const now = Date.now();
	const ends = (at: number) => hintOf(answered("finish"), ["finish"], at);
	expect(ends(now)).toBeDefined();
	ran("gbench case a=support/r1", 2);
	ran("gbench case a=support/r1", 2);
	expect(hintOf(answered("case"), ["case"], now + 1)).toBeUndefined();
	expect(ends(now + 59 * 60_000)).toBeUndefined();
	expect(ends(now + 61 * 60_000)).toBeDefined();
});

test("the command line says it, in --json as a hint of its envelope, and never to the judging panel; a note typed is not kept among the commands", () => {
	const project = mkdtempSync(join(tmpdir(), "gbench-reminded-"));
	const folder = Records.recordsFolderOf(project);
	mkdirSync(folder, { recursive: true });
	const gbench = (words: string[], more: Record<string, string> = {}) =>
		Bun.spawnSync(
			["bun", NO_ENV_FILE, join(import.meta.dir, "..", "main.ts"), ...words],
			{
				cwd: project,
				env: {
					...process.env,
					GBENCH_HOME: home,
					GBENCH_NO_HUB: "1",
					GBENCH_PANEL: undefined,
					...more,
				},
				windowsHide: true,
			},
		).stdout.toString();
	ran("gbench projects", 2, undefined, folder);
	ran("gbench projects", 2, undefined, folder);
	expect(gbench(["projects"], { GBENCH_PANEL: "its place" })).not.toContain(
		"hint:",
	);
	expect(JSON.parse(gbench(["projects", "--json"]))).toMatchObject({
		kind: "projects",
		hint: [expect.stringContaining("that took 3 tries")],
	});
	expect(gbench(["projects"])).not.toContain("hint:");
	gbench(["feedback", "it reads /home/ana/rules.json"]);
	expect(
		Records.newestCommands(folder).map(({ command }) => command),
	).not.toContainEqual(expect.stringContaining("feedback"));
}, 30_000);
