// What `--help` says: an experiment's verbs first, and nothing of how the bench was planned.
import { expect, test } from "bun:test";
import { parseCommand, usageText, verbHelpText } from "./verb-table";

// each verb once: the help names every form of it (T122)
const verbs = [
	...new Set(
		[...usageText().matchAll(/^ {2}gbench ([a-z-]+)/gm)].map(
			([, verb = ""]) => verb,
		),
	),
];

test("the experiment's verbs come before what reads and records runs", () => {
	expect(verbs.slice(0, 5)).toEqual(["start", "case", "try", "finish", "show"]);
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
		expect(text).not.toContain("3 not finished: run the next: line");
	}
	// CLI decision 6: exit 3 always means its next: line
	const parsed = parseCommand(["try", "--help"]);
	expect("entry" in parsed && verbHelpText(parsed.entry)).toContain(
		"3 not finished: run the next: line",
	);
});

test("what a file's questions, checks, readers and references look like is in start's own help", () => {
	const parsed = parseCommand(["start", "--help"]);
	const text = "entry" in parsed ? verbHelpText(parsed.entry) : "";
	for (const said of [
		'tells arrival sooner: "Which reply',
		"gbench case then names the run that fills it",
		"check: ./checks/day-first.mjs",
		"read: ./readers/reply.mjs",
		'({ markdown: "…" }) or ({ json: <value> })',
		"reference: the case's own entry",
		"<case>: <anything the check reads>",
	])
		expect(text).toContain(said);
});

test("C3 #13: start's help lays the file out as gbench start drafts it and the skill shows it: final and work_on under agent:", () => {
	const parsed = parseCommand(["start", "--help"]);
	const text = "entry" in parsed ? verbHelpText(parsed.entry) : "";
	const at = (line: string) => text.indexOf(line);
	expect(at("  agent:")).toBeGreaterThan(at("  person:"));
	expect(at("    final: <graph>/<step>")).toBeGreaterThan(at("  agent:"));
	expect(at("    work_on: <graph>/<step>")).toBeGreaterThan(at("  agent:"));
	expect(text).toContain("any line may stand under either");
});

test("CLI decision 2: --yes and --unpriced-ok are refused, the line to run instead spelling the yes --ok", () => {
	expect(parseCommand(["capture", "on", "--yes"])).toEqual({
		refused:
			"--yes is now --ok '<their words>': the person's yes, in their words",
		instead: "gbench capture on --ok '<their words>'",
	});
	expect(
		parseCommand(["run", "shop", "--unpriced-ok", "fine", "--label", "a"]),
	).toEqual({
		refused:
			"--unpriced-ok is now --ok '<their words>': the person's yes, in their words",
		instead: "gbench run shop --ok '<their words>' --label a",
	});
	expect(parseCommand(["resend", "lab", "--ok", "fine"])).toMatchObject({
		flags: { ok: "fine" },
	});
});

test("CLI decision 1: record's first word that is not its own starts the app's command, every word after it the app's", () => {
	for (const typed of [
		["record", "npm", "run", "dev", "--port", "3000"],
		["record", "--", "npm", "run", "dev", "--port", "3000"],
	])
		expect(parseCommand(typed)).toMatchObject({
			args: [],
			command: ["npm", "run", "dev", "--port", "3000"],
		});
	expect(parseCommand(["record", "on"])).toMatchObject({
		args: ["on"],
	});
	expect(parseCommand(["record", "3"])).not.toHaveProperty("command");
});

test("finish's help says that ending with no version is free (T16)", () => {
	const parsed = parseCommand(["finish", "--help"]);
	expect("entry" in parsed && verbHelpText(parsed.entry)).toContain(
		"nothing sent, it costs nothing",
	);
});

test("V1-49: start, try and finish name exit 4, a judging agent that never came (CLI decision 7)", () => {
	for (const verb of ["start", "try", "finish"]) {
		const parsed = parseCommand([verb, "--help"]);
		expect("entry" in parsed && verbHelpText(parsed.entry)).toContain(
			"· 4 no progress",
		);
	}
});

test('V1-54: try\'s help names versions.install and "none"', () => {
	const parsed = parseCommand(["try", "--help"]);
	expect("entry" in parsed && verbHelpText(parsed.entry)).toContain(
		'"none" installs nothing',
	);
});

test("T122: a typo for --ok is corrected as the person's ask, their words to fill, never a next: into a refusal", () => {
	expect(parseCommand(["purge", "--of"])).toEqual({
		refused: "unknown option --of: did you mean --ok?",
		instead: "ask: gbench purge --ok '<their words>'",
	});
});

test("T122: the global help names every form of every verb: record <app command>, purge --older-than and --versions", () => {
	const help = usageText();
	expect(help).toContain("  gbench record [--] <your app's start command…>");
	expect(help).toContain("  gbench purge --older-than <n>m|h|d|w");
	expect(help).toContain("  gbench purge --versions");
});

test("F13: record's help says its hook loads in Node apps only, and what a Python app takes", () => {
	const parsed = parseCommand(["record", "--help"]);
	const help = "entry" in parsed ? verbHelpText(parsed.entry) : "";
	expect(help).toContain("Node apps only");
	expect(help).toContain("gbench capture on --dry-run");
});

test("D30: --no and --calls take the word after them, or none", () => {
	const flagsOf = (...words: string[]) => {
		const parsed = parseCommand(["show", "v1", ...words]);
		return "refused" in parsed ? parsed.refused : parsed.flags;
	};
	expect(flagsOf("--no")).toEqual({ no: true });
	expect(flagsOf("--no", "says the date", "--max", "500")).toEqual({
		no: "says the date",
		max: "500",
	});
	expect(flagsOf("--calls", "--json")).toEqual({ calls: true, json: true });
	expect(flagsOf("--calls", "all")).toEqual({ calls: "all" });
});
