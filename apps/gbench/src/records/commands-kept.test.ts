import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commandsMark, keptCommands } from "./commands-kept";
import { dropOldCommands, forgetCommands, keepCommand } from "./keep-command";

const folderMade = () => mkdtempSync(join(tmpdir(), "gbench-commands-"));
const typed = (command: string, output = "done") => ({
	command,
	output,
	exit: 0,
	address: "gbench://shop",
	isAct: false,
});

test("a command is kept with all it printed, oldest first, and moves the mark", () => {
	const folder = folderMade();
	keepCommand(folder, typed("gbench", "one\ntwo · three"));
	const mark = commandsMark(folder);
	expect(keptCommands(folder).map(({ output }) => output)).toEqual([
		"one\ntwo · three",
	]);
	keepCommand(folder, typed("gbench show"));
	expect(commandsMark(folder)).not.toBe(mark);
	expect(keptCommands(folder).map(({ command }) => command)).toEqual([
		"gbench",
		"gbench show",
	]);
	forgetCommands(folder);
	expect(keptCommands(folder)).toEqual([]);
});

test("a very long answer is cut, and says so; the oldest commands go as new ones come", () => {
	const folder = folderMade();
	const long = "x".repeat(300_000);
	for (let n = 1; n <= 65; n++) {
		keepCommand(folder, typed(`gbench ${n}`, long));
		dropOldCommands(folder);
	}
	const kept = keptCommands(folder);
	expect(kept.at(-1)?.output).toEndWith(
		"… 100000 more characters, not kept here: the agent saw them",
	);
	expect(kept.at(-1)?.chars).toBe(300_000);
	expect(kept.at(-1)?.command).toBe("gbench 65");
	expect(kept.length).toBeGreaterThanOrEqual(20);
	expect(kept.length).toBeLessThan(45);
	expect(readdirSync(folder)).toHaveLength(2);
});

test("a folder that keeps no records is never made", () => {
	const folder = join(folderMade(), "none");
	keepCommand(folder, typed("gbench --help"));
	expect(existsSync(folder)).toBe(false);
});
