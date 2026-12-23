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
		"gbench record lists the recordings",
		"check: ./checks/day-first.mjs",
		"read: ./readers/reply.mjs",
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
	// V1-34: before an app's command, the next word is the app's own
	expect(
		parseCommand(["record", "--unpriced-ok", "node", "scripts/intake-app.ts"]),
	).toMatchObject({
		instead: "gbench record --ok '<their words>' node scripts/intake-app.ts",
	});
	expect(parseCommand(["resend", "lab", "--ok", "fine"])).toMatchObject({
		flags: { ok: "fine" },
	});
});

test("CLI decision 1: record's first word that is not its own starts the app's command, every word after it the app's", () => {
	for (const typed of [
		["record", "--ok", "yes", "npm", "run", "dev", "--port", "3000"],
		["record", "--ok", "yes", "--", "npm", "run", "dev", "--port", "3000"],
	])
		expect(parseCommand(typed)).toMatchObject({
			args: [],
			flags: { ok: "yes" },
			command: ["npm", "run", "dev", "--port", "3000"],
		});
	expect(parseCommand(["record", "on", "--ok", "yes"])).toMatchObject({
		args: ["on"],
	});
	expect(parseCommand(["record", "3"])).not.toHaveProperty("command");
});

test("finish's help says that ending with no version is free (T16)", () => {
	const parsed = parseCommand(["finish", "--help"]);
	expect("entry" in parsed && verbHelpText(parsed.entry)).toContain(
		"With none it ends the experiment for free",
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
	expect(parseCommand(["record", "--of"])).toEqual({
		refused: "unknown option --of: did you mean --ok?",
		instead: "ask: gbench record --ok '<their words>'",
	});
	expect(parseCommand(["record", "--of", "npm", "run", "dev"])).toMatchObject({
		instead: "ask: gbench record --ok '<their words>' npm run dev",
	});
});

test("T122: the global help names every form of every verb: record <app command>, purge --older-than and --versions", () => {
	const help = usageText();
	expect(help).toContain(
		"  gbench record [--ok '<their words>'] [--] <your app's start command…>",
	);
	expect(help).toContain("  gbench purge --older-than <n>m|h|d|w");
	expect(help).toContain("  gbench purge --versions");
});

test("SQ15: the round's flags each have a line of help: try --quick and --full, show --not-won, finish --full (a no-op there)", () => {
	const helpOf = (verb: string) => {
		const command = parseCommand([verb]);
		if ("refused" in command) throw new Error(command.refused);
		return verbHelpText(command.entry);
	};
	expect(helpOf("try")).toMatch(/\n {2}--quick {3}the quick look: /);
	expect(helpOf("try")).toMatch(/\n {2}--full {3}no early stop: /);
	expect(helpOf("show")).toMatch(
		/\n {2}<version> --not-won {3}the cases it did not win/,
	);
	expect(helpOf("finish")).toMatch(
		/\n {2}--full {3}no-op: finish never stops early/,
	);
	const finish = parseCommand(["finish", "v2", "--full"]);
	expect("refused" in finish).toBe(false);
});
