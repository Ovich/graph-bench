// A verb's subcommand is checked by the parser, before any instance starts (node-replay FIX6 S-5).
import { expect, test } from "bun:test";
import { parseCommand } from "./verb-table";

test("an unknown version subcommand is refused by the parser, the subcommands named", () => {
	const parsed = parseCommand(["version", "remove", "v2"]);
	expect(parsed).toEqual({
		refused: "version takes list, pin, add, stop, rm: not remove",
		instead: "gbench version --help",
	});
});

test("bare version, each known subcommand and --help on any word parse", () => {
	for (const typed of [
		["version"],
		["version", "list"],
		["version", "rm", "v2"],
		["version", "add", "v2", "--worktree", "../v2"],
		["version", "remove", "--help"],
	])
		expect("refused" in parseCommand(typed)).toBe(false);
});
