// The judging panel's process: named for its project and experiment, away from the person's settings, words and key, in
// an empty folder among the experiment files; another agent in its place gets the same instructions on its standard input.
import { afterAll, beforeAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { panelAnswer, panelProcessOf } from "./judging-panel";

const root = mkdtempSync(join(tmpdir(), "gbench-panel-"));
const homeBefore = process.env.GBENCH_HOME;
// what the panel reads its experiment from is the home's
beforeAll(() => {
	process.env.GBENCH_HOME = join(root, "home");
});
afterAll(() => {
	if (homeBefore === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = homeBefore;
	rmSync(root, { recursive: true, force: true });
});

const none = async () => [];

/** A project whose panel is `agent`, a script, else Claude Code, with so many experiments open. */
function project(name: string, { agent = "", open = 1 } = {}) {
	const folder = join(root, name);
	const at = join(folder, "experiments", "judging-panel");
	mkdirSync(join(folder, ".git"), { recursive: true });
	mkdirSync(at, { recursive: true });
	writeFileSync(
		join(folder, "langgraph.json"),
		'{ "graphs": { "a": "./a.ts:a" } }',
	);
	const says = (script: string) => writeFileSync(join(at, "agent.mjs"), script);
	if (agent) {
		says(agent);
		writeFileSync(
			join(folder, "gbench.json"),
			'{ "judges": { "command": "bun ./agent.mjs" } }',
		);
	}
	const records = Records.open(folder, { clock: () => new Date() });
	for (let n = 1; n <= open; n++)
		records.experiments.add(`Question ${n}`, {
			versions: [],
		} as unknown as Parameters<typeof records.experiments.add>[1]);
	return { folder, at, says, records };
}

const after = (command: string[], flag: string) =>
	command[command.indexOf(flag) + 1] ?? "";

test("Claude Code, when nothing else is asked: a named session with none of the person's settings, and no key", () => {
	const { folder, records } = project("shop");
	const {
		command,
		env,
		stdin,
		folder: at,
	} = panelProcessOf(
		{ project: records.project, n: 19 },
		{
			PATH: "p",
			ANTHROPIC_API_KEY: "placeholder",
			ANTHROPIC_AUTH_TOKEN: "placeholder",
			GBENCH_ANTHROPIC_API_KEY: "placeholder",
		},
	);
	expect(at).toBe(join(folder, "experiments", "judging-panel"));
	expect(after(command, "--name")).toBe("judging panel · shop · exp:19");
	expect(after(command, "--setting-sources")).toBe("");
	expect(command).toContain("--strict-mcp-config");
	expect(env).toEqual({ PATH: "p" });
	// what the panel is told first is what its judges are given of a conversation
	expect(stdin).toBe("Judge.");
	// the one command it may run is the one it is told to
	const allowed = /^Bash\((.+ judge --exp 19)\)$/.exec(
		after(command, "--allowedTools"),
	);
	expect(after(command, "--system-prompt")).toContain(allowed?.[1] ?? "none");
	const { judge } = JSON.parse(after(command, "--agents"));
	expect(judge.tools).toEqual(["Read", "Write"]);
	const { permissions, autoMemoryEnabled, includeGitInstructions } = JSON.parse(
		after(command, "--settings"),
	);
	expect(autoMemoryEnabled).toBe(false);
	// the last commits say what was changed
	expect(includeGitInstructions).toBe(false);
	expect(permissions.blockReadsOutsideWorkingDirectories).toBe(true);
	// a comparison's setup, beside its folder, names the versions
	expect(permissions.deny[0]).toEndWith("/judges/*.md)");
	expect(after(command, "--add-dir")).toBe(
		join(records.project.recordsFolder, "judges"),
	);
	records.close();
});

test("another agent, by gbench.json: its instructions on its standard input, its words and its failure said", async () => {
	const { folder, at, says, records } = project("other", {
		agent:
			'await Bun.write("told.txt", await Bun.stdin.text()); console.log("12 files judged");',
	});
	const done = await panelAnswer(folder, none);
	expect(done).toMatchObject({
		exit: 0,
		text: "the judging panel: 12 files judged",
	});
	// the one experiment open is named to it: another may open while it works
	expect(readFileSync(join(at, "told.txt"), "utf8")).toContain(
		" judge --exp 1\n",
	);
	// the folder its session is opened to is there before the first comparison is
	expect(existsSync(join(records.project.recordsFolder, "judges"))).toBe(true);
	const partly = await panelAnswer(folder, async () => ["a.txt", "b.txt"]);
	expect(partly).toMatchObject({
		exit: 1,
		next: ["gbench judge --exp 1 --panel"],
	});
	expect(partly?.text).toContain("ended, 2 files not judged: 12 files judged");
	says('console.error("not logged in"); process.exit(3);');
	const failed = await panelAnswer(folder, none);
	expect(failed?.exit).toBe(1);
	expect(failed?.text).toContain("ended with exit 3: not logged in");
	records.close();
});

test("several experiments open: a panel is one's, named; none named, it asks which and starts nothing", async () => {
	const { folder, records } = project("several", {
		agent: "console.log((await Bun.stdin.text()).match(/--exp \\d+/)[0]);",
		open: 2,
	});
	const asks = await panelAnswer(folder, none);
	expect(asks).toMatchObject({
		exit: 2,
		next: ["gbench judge --exp 2 --panel", "gbench judge --exp 1 --panel"],
	});
	expect(asks?.text).toContain("exp:2 Question 2 · exp:1 Question 1");
	const left: number[] = [];
	const both = await Promise.all(
		["1", "exp:2"].map((exp) =>
			panelAnswer(folder, async (n) => (left.push(n), []), exp),
		),
	);
	expect(both.map((each) => each?.text)).toEqual([
		"the judging panel: --exp 1",
		"the judging panel: --exp 2",
	]);
	expect(left.toSorted()).toEqual([1, 2]);
	expect((await panelAnswer(folder, none, "7"))?.exit).toBe(2);
	records.close();
});

/** Says when it began and ended, a while apart. */
const TIMED = `const { appendFileSync } = await import("node:fs");
appendFileSync("times.txt", "began "); await Bun.sleep(400); appendFileSync("times.txt", "ended ");`;
const timesOf = (at: string) => readFileSync(join(at, "times.txt"), "utf8");

test("one panel an experiment: a second waits for the first to end; another experiment's, and another project's, do not", async () => {
	const one = project("one", { agent: TIMED, open: 2 });
	await Promise.all([
		panelAnswer(one.folder, none, "1"),
		panelAnswer(one.folder, none, "1"),
	]);
	expect(timesOf(one.at)).toBe("began ended began ended ");
	const other = project("another", { agent: TIMED });
	rmSync(join(one.at, "times.txt"));
	const began = performance.now();
	await Promise.all([
		panelAnswer(one.folder, none, "1"),
		panelAnswer(one.folder, none, "2"),
		panelAnswer(other.folder, none),
	]);
	expect(timesOf(one.at)).toStartWith("began began ");
	expect(timesOf(other.at)).toBe("began ended ");
	expect(performance.now() - began).toBeLessThan(10_000);
	for (const { records } of [one, other]) records.close();
});

test("no records yet: nothing is started", async () => {
	const folder = join(root, "nothing");
	mkdirSync(folder);
	expect(await panelAnswer(folder, none)).toBeUndefined();
	expect(existsSync(join(folder, "experiments"))).toBe(false);
});
