// What `--help` says: an experiment's verbs first, and nothing of how the bench was planned.
import { expect, test } from "bun:test";
import { parseCommand, usageText, verbHelpText } from "./verb-table";

const verbs = [...usageText().matchAll(/^ {2}gbench ([a-z-]+)/gm)].map(
	([, verb = ""]) => verb,
);

test("the experiment's verbs come before what reads and records runs", () => {
	expect(verbs.slice(0, 7)).toEqual([
		"start",
		"try",
		"finish",
		"show",
		"why",
		"judge",
		"set-aside",
	]);
	expect(verbs).toContain("run");
});

test("no help names a plan's own number", () => {
	const helps = verbs.flatMap((verb) => {
		const parsed = parseCommand([verb, "--help"]);
		return "entry" in parsed ? [verbHelpText(parsed.entry)] : [];
	});
	expect(helps).toHaveLength(verbs.length);
	for (const text of [usageText(), ...helps])
		expect(text).not.toMatch(/#[A-Z]{0,2}\d|\b[A-Z]{1,4}-?\d+\b/);
});

test("exit 3 of a run or a resume says to wait, never the same line again", () => {
	for (const verb of ["run", "resume"]) {
		const parsed = parseCommand([verb, "--help"]);
		const text = "entry" in parsed ? verbHelpText(parsed.entry) : "";
		expect(text).toContain("3 not finished: it runs on; gbench wait");
		expect(text).not.toContain("3 not finished: the same line again");
	}
	const parsed = parseCommand(["try", "--help"]);
	expect("entry" in parsed && verbHelpText(parsed.entry)).toContain(
		"3 not finished: the same line again",
	);
});

test("what a file's questions, checks, readers and references look like is in start's own help", () => {
	const parsed = parseCommand(["start", "--help"]);
	const text = "entry" in parsed ? verbHelpText(parsed.entry) : "";
	for (const said of [
		'says when: "Which reply',
		"gbench record lists the recordings",
		"check: ./checks/day-first.mjs",
		"read: ./readers/reply.mjs",
		"reference: the case's own entry",
		"<case>: <anything the check reads>",
	])
		expect(text).toContain(said);
});
