// What `start` holds a file against before it opens, every fault at its line, and what it says; then what a first `try`
// looks at of the cases it asks for, before anything is spent.
import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "../lib/git-fixture";
import { Versions } from "../versions";
import { everyCaseChecked } from "./cases-checked.fixture";
import { permissionsMissing } from "./permissions";
import { planOf } from "./plan";
import { FILE, MODEL, shopWith } from "./shop.fixture";
import { startVerb } from "./start-verb";

// each check of a file runs its readers and its checks, each in a process of its own
setDefaultTimeout(20_000);

const check = async (
	made: Parameters<typeof shopWith>[0],
	text: string = FILE,
) => {
	const shop = shopWith(made);
	shop.write(text);
	return { shop, answer: await shop.start() };
};

test("start opens on the goal, the step and today's commit: what is asked, nothing sent, no case kept", async () => {
	const { shop, answer } = await check({ conversations: 12 });
	expect(answer.exit).toBe(0);
	const { commit = "" } = Versions.refNamed(shop.folder, "main") ?? {};
	expect(answer.text.split("\n").slice(0, 2)).toEqual([
		`exp:1 opened · measured from ${commit.slice(0, 7)}, today's commit · 12 conversations`,
		"  better: says when · must not worsen: kind, length",
	]);
	expect(shop.sent).toEqual([]);
	expect(shop.records.cases.list()).toEqual([]);
});

test("several places of one conversation are one conversation", async () => {
	const { answer } = await check({
		conversations: 8,
		threadOf: (n) => `t${n % 4}`,
	});
	expect(answer.text.split("\n")[0]).toEndWith(" · 4 conversations");
});

test("packages nothing says how to install are a fault before anything is paid", async () => {
	const shop = shopWith();
	const files = {
		"langgraph.json":
			'{ "node_version": "20", "graphs": { "shop": "./g.ts:g" } }',
		"package.json": '{ "dependencies": { "zod": "4" } }',
	};
	const committed = (more: Record<string, string>) => {
		for (const [name, text] of Object.entries(more))
			writeFileSync(join(shop.folder, name), text);
		git(shop.folder, "add", ...Object.keys(more));
		git(shop.folder, "commit", "-qm", "more");
	};
	committed(files);
	const lacking = await shop.start();
	expect(lacking.exit).toBe(2);
	expect(lacking.text).toContain(
		"line 4: work_on: the bench serves each version from a copy of its commit, where package.json's packages are to be installed, and the commit holds no lockfile",
	);
	expect((await shop.start()).exit).toBe(2);
	// there, and not committed: the copy would not have it
	writeFileSync(join(shop.folder, "package-lock.json"), "{}");
	expect((await shop.start()).exit).toBe(2);
	committed({ "package-lock.json": "{}" });
	expect((await shop.start()).exit).toBe(0);
});

test("every fault at once and at its line; what only a case shows waits for the first try, which sends nothing either", async () => {
	const { shop, answer } = await check(
		undefined,
		FILE.replace("shop/send", "store/send")
			.replace("words 2-12", "wordz 10-45")
			.concat("  read: nothing-there\n"),
	);
	expect(answer.exit).toBe(2);
	expect(answer.next).toHaveLength(1);
	const lines = answer.text.split("\n");
	expect(lines[0]).toBe("experiment.yaml: 3 faults");
	expect(lines.slice(1).map((line) => line.trim())).toEqual([
		expect.stringContaining(
			"line 3: final: store/send is in another graph than shop/write",
		),
		expect.stringContaining(
			"line 11: must not worsen › length: check wordz: no",
		),
		expect.stringContaining("line 14: read: "),
	]);
	shop.write(
		FILE.replace("[write, send]", "[send]").replace(MODEL, "claude-opus-5-5"),
	);
	expect((await shop.start()).exit).toBe(0);
	const tried = await shop.tryIt(shop.worktree("a", "Monday"));
	expect(tried.exit).toBe(2);
	expect(tried.text.split("\n").map((line) => line.trim())).toEqual([
		"experiment.yaml: 2 faults",
		expect.stringContaining(
			`line 12: may pay for: write, send called ${MODEL}: list it if replays may`,
		),
		expect.stringContaining("line 13: safe to replay: write runs at every"),
	]);
	expect(shop.sent).toEqual([]);
	expect(shop.cases()).toEqual([]);
});

test("a step that ran in nothing recorded may be new: told, with those that did, and it opens", async () => {
	const { answer } = await check(
		undefined,
		FILE.replace("shop/write", "shop/nowhere"),
	);
	expect(answer.exit).toBe(0);
	expect(answer.text).toContain(
		"\n  nowhere ran in nothing recorded of shop; the steps that did: plan, write, send",
	);
});

test("only a run that failed before any step: the sentence is whole", async () => {
	const shop = shopWith();
	shop.records.state.tasksOf = () => [];
	const { exit, text } = await shop.start();
	expect(exit).toBe(0);
	expect(text).toContain(
		"\n  no run recorded of shop came to a step yet: write, send known by the file alone",
	);
	expect(text).not.toContain("ran in nothing recorded");
});

test("a graph, a recording or a file that is not there says what there is", async () => {
	const why = async (text: string) =>
		(await check(undefined, text)).answer.text;
	expect(await why(FILE.replaceAll("shop/", "store/"))).toContain(
		"line 4: work_on: store: its name isn't a served graph id",
	);
	expect(await why(FILE.replace("recording:1", "recording:7"))).toContain(
		"line 6: cases › from: recording:7 holds no run of shop; its recordings: recording:1",
	);
	expect(await why(FILE.concat("  references: held.yaml\n"))).toContain(
		"line 14: references: held.yaml: ",
	);
});

test("a recording that is not there, beside one that is", async () => {
	const shop = shopWith();
	shop.write(FILE.replace("recording:1", "[recording:1, recording:9]"));
	expect((await shop.start()).text).toContain(
		"line 6: cases › from: recording:9 holds no run of shop; its recordings: recording:1",
	);
});

test("a thread the file names and nobody recorded is a fault; the start of an id does for it", async () => {
	const id = (n: number) => `00${n % 2}${String(n).padStart(5, "0")}-aaaa-bbbb`;
	const shop = shopWith({ conversations: 7, threadOf: id });
	const told = async (...ids: string[]) => {
		shop.write(
			FILE.replace(
				"{ from: recording:1 }",
				`{ from: ["${ids.map((id) => `thread:${id}`).join('", "')}"] }`,
			),
		);
		return await shop.start();
	};
	const all = [1, 2, 3, 4, 5, 6].map(id);
	expect((await told(...all)).exit).toBe(0);
	expect((await told(...all.map((each) => each.slice(0, 8)))).exit).toBe(0);
	const unknown = await told(...all, "0099-none");
	expect(unknown.exit).toBe(2);
	expect(unknown.text).toContain(
		"line 6: cases › from: no thread 0099-none; its threads: thread:",
	);
});

test("what versions are measured from is said; no such branch is a fault, and a version's own commit is told", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	const commit = shop.records.versions.get("v1")?.commit.slice(0, 7);
	shop.write(`${FILE}  original: a\n`);
	const own = (await shop.start()).text;
	// not on this folder's branch: no count of commits since
	expect(own).toStartWith(`exp:2 opened · measured from ${commit} · `);
	expect(own).toContain(
		"\n  the original is v1's own commit: versions would be measured against v1; name another with original: <branch or commit>\n",
	);
	shop.write(`${FILE}  original: no-such\n`);
	const wrong = await shop.start();
	expect(wrong.exit).toBe(2);
	expect(wrong.text).toContain(
		"line 14: original: no branch or commit no-such",
	);
	expect(shop.records.experiments.running()?.n).toBe(2);
});

test("references that leave cases out, or that no check reads, are told and stop nothing", async () => {
	const shop = shopWith();
	const held = join(shop.folder, "held.yaml");
	writeFileSync(held, "r1: [Monday]\nr2: [Monday]\n");
	const checks = join(shop.records.project.recordsFolder, "checks");
	mkdirSync(checks, { recursive: true });
	const reading = (text: string) => {
		writeFileSync(
			join(checks, "days.mjs"),
			`export const nodes = ["write"];\nexport default (${text}) => ({ pass: true });\n`,
		);
		shop.write(
			`${FILE.replace("length: { check: words 2-12 }", "days: { check: days }")}  references: held.yaml\n`,
		);
		return shop.start();
	};
	expect((await reading("{ nodes }")).exit).toBe(0);
	expect(everyCaseChecked(shop.context).join("\n")).toContain(
		"held.yaml: 2 of 12 cases covered, not r3, r4, r5, r6, r7, r8, r9, r10, r11, r12; no check here reads it",
	);
	await reading("{ nodes, reference }");
	expect(everyCaseChecked(shop.context).join("\n")).not.toContain(
		"no check here reads it",
	);
});

test("each step has its own reader; each reader and check is tried on what its cases recorded, before anything is paid for", async () => {
	const shop = shopWith();
	const { recordsFolder } = shop.records.project;
	const script = (folder: "readers" | "checks", name: string, body: string) => {
		mkdirSync(join(recordsFolder, folder), { recursive: true });
		writeFileSync(join(recordsFolder, folder, `${name}.mjs`), body);
	};
	const AT_FINAL =
		'  at the final step: { better: { warm: "Which is warmer?" }, read: last }\n';
	const checked = async (more = "", file = FILE) => {
		shop.write(`${file}  read: own\n${more}`);
		return await shop.start();
	};
	script(
		"readers",
		"own",
		"export default ({ nodes: [{ output }] }) => output.reply;",
	);
	script(
		"readers",
		"last",
		'export default ({ nodes: [{ node, output }] }) => node === "send" ? output.sent : ({ leftOut: "not what is sent" });',
	);
	const said = () => everyCaseChecked(shop.context).join("\n");
	expect((await checked(AT_FINAL)).exit).toBe(0);
	expect(said()).not.toContain("gives nothing");
	// the final step read by the reader of the other one: told before a replay is paid for
	expect((await checked(AT_FINAL.replace("last", "own"))).exit).toBe(0);
	expect(said()).toContain(
		"reader own gives nothing on 12 of 12 as recorded: r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11, r12 (reader own answered null, expected a text or { leftOut })",
	);
	// its file does not load, or is no function; what is wrong elsewhere is told with it
	script("readers", "own", "export default 3;");
	const broken = await checked("", FILE.replace("words 2-12", "wordz 1"));
	expect(broken.text).toContain("experiment.yaml: 2 faults");
	expect(broken.text).toContain(
		"read: reader own: its default export is not a function",
	);
	script(
		"readers",
		"own",
		"export default ({ nodes: [{ output }] }) => output.reply;",
	);
	// a check that breaks on a case is told, with the case
	const named = FILE.replace("check: words 2-12", "check: topical");
	script(
		"checks",
		"topical",
		'export const nodes = ["write"]; export default ({ sources }) => { if (sources.topic.endsWith("r3")) throw new Error("no topic"); return { pass: true }; };',
	);
	expect((await checked("", named)).exit).toBe(0);
	expect(said()).toContain(
		"check topical gives nothing on 1 of 12 as recorded: r3 (topical throws: Error: no topic)",
	);
	expect(shop.sent).toEqual([]);
});

test("what keeps a question from any result is said, and it opens: nothing to win, a final step never seen after", async () => {
	const shop = shopWith();
	shop.write(
		FILE.replace(/ {2}better:\n.*\n/, "").replace("shop/send", "shop/plan"),
	);
	const facts = [
		"plan never ran after write in what is recorded: what is improved there may never be seen at the end",
		"nothing is asked under better: a version can be worse here, or lose nothing, never better",
	];
	const told = await shop.start();
	expect(told.exit).toBe(0);
	expect(told.text.split("\n").slice(1, 4)).toEqual([
		"  must not worsen: kind, length",
		...facts.map((each) => `  ${each}`),
	]);
});

test("a check and a reader named by a path are files beside the experiment's, wherever the line is run", async () => {
	const shop = shopWith();
	shop.write(
		`${FILE.replace("check: words 2-12", "check: ./checks/short.mjs 60")}  read: ./readers/own.mjs\n`,
	);
	const missing = await shop.start();
	expect(missing.text).toContain("experiment.yaml: 2 faults");
	expect(missing.text).toContain(
		`line 11: must not worsen › length: check ./checks/short.mjs: no file ${join(shop.folder, "checks", "short.mjs")}`,
	);
	expect(missing.text).toContain(
		`line 14: read: reader ./readers/own.mjs: no file ${join(shop.folder, "readers", "own.mjs")}`,
	);
	for (const folder of ["checks", "readers"])
		mkdirSync(join(shop.folder, folder));
	writeFileSync(
		join(shop.folder, "checks", "short.mjs"),
		'export const nodes = ["write"]; export default ({ nodes: [{ output }], arg }) => ({ pass: output.reply.length < Number(arg) });',
	);
	writeFileSync(
		join(shop.folder, "readers", "own.mjs"),
		"export default ({ nodes: [{ output }] }) => output.reply;",
	);
	const right = await shop.start();
	expect(right.exit).toBe(0);
	expect(right.text).not.toContain("gives nothing");
});

test("nothing recorded yet: every fault of the file is told all the same, and once right it opens", async () => {
	const shop = shopWith({ conversations: 0 });
	writeFileSync(join(shop.folder, "held.yaml"), "- not by case\n");
	writeFileSync(
		join(shop.folder, "langgraph.json"),
		JSON.stringify({ graphs: { shop: "./shop.ts:graph" } }),
	);
	const file = FILE.replace("  cases: { from: recording:1 }\n", "");
	shop.write(
		`${file.replace("words 2-12", "wordz 1")}  read: none-such\n  references: held.yaml\n  original: nowhere\n`,
	);
	const wrong = await shop.start();
	expect(wrong.text.split("\n")).toEqual([
		"experiment.yaml: 4 faults",
		expect.stringContaining("line 10: must not worsen › length: check wordz"),
		expect.stringContaining(
			"line 13: read: reader none-such: name its file beside this one, ./readers/none-such.mjs",
		),
		expect.stringContaining("line 14: references: held.yaml: what each case"),
		expect.stringContaining("line 15: original: no branch or commit nowhere"),
	]);
	shop.write(file);
	const right = await shop.start();
	expect(right.exit).toBe(0);
	expect(right.text).toContain("\n  no case yet, recording is on\n");
	expect(right.next).toEqual(["play the app: recording is on"]);
});

test("what would stop to ask the person: the rules Claude Code lacks, from its settings; none where it asks nothing; git only for the work folder, only what making a version needs (T72, T72b)", async () => {
	const root = mkdtempSync(join(tmpdir(), "gbench-permissions-"));
	const [folder, configFolder] = [join(root, "app"), join(root, "claude")];
	mkdirSync(join(folder, ".claude"), { recursive: true });
	mkdirSync(configFolder);
	const folders = {
		judges: "C:\\bench\\judges\\1a2b",
		work: "C:\\code\\app-work",
		typed: "../app-work",
	};
	const missing = (permissions?: unknown) => {
		writeFileSync(
			join(folder, ".claude", "settings.json"),
			JSON.stringify(permissions ? { permissions } : {}),
		);
		return permissionsMissing({ folder, configFolder }, folders);
	};
	const rules = [
		"Bash(gbench:*)",
		"Bash(git worktree add:*)",
		...["add", "commit", "diff", "status", "log", "rev-parse"].map(
			(verb) => `Bash(git -C ../app-work ${verb}:*)`,
		),
		"Read(//c/code/app-work/**)",
		"Edit(//c/code/app-work/**)",
		"Read(//c/bench/judges/1a2b/**)",
		"Edit(//c/bench/judges/1a2b/**)",
	];
	expect(missing()).toEqual(rules);
	// T96 #11: a comparison begun in the former judges' folder goes on there: it is named too
	writeFileSync(join(folder, ".claude", "settings.json"), "{}");
	expect(
		permissionsMissing(
			{ folder, configFolder },
			{ ...folders, formerJudges: "C:\\bench\\old-judges\\1a2b" },
		).slice(-2),
	).toEqual([
		"Read(//c/bench/old-judges/1a2b/**)",
		"Edit(//c/bench/old-judges/1a2b/**)",
	]);
	// nothing that reaches a remote or rewrites history
	for (const verb of [
		"push",
		"fetch",
		"pull",
		"reset",
		"rebase",
		"branch",
		"checkout",
		"clean",
	])
		expect(rules.join(" ")).not.toContain(` ${verb}`);
	expect(rules).not.toContain("Bash(git -C ../app-work:*)");
	// told as something to pass on, never as something to allow itself
	const shop = shopWith();
	const started = () =>
		startVerb(shop.context, {
			verb: "start",
			args: [shop.path],
			flags: {},
			folder: shop.folder,
			agentConfig: configFolder,
		});
	shop.write(FILE.replace("words 2-12", "wordz"));
	const { text, exit } = await started();
	expect(exit).toBe(2);
	expect(text).toContain(
		"to go on alone, these need the person's leave, in their settings: Bash(gbench:*), Bash(git worktree add:*), Bash(git -C ../shop-work add:*), Bash(git -C ../shop-work commit:*)",
	);
	expect(text).not.toMatch(/prompts off|settings\.json/);
	// opened, the answer says the experiment alone (runs-cases-waves, section 3)
	shop.write(FILE);
	expect((await started()).text).not.toContain("the person's leave");
	expect(missing({ allow: rules })).toEqual([]);
	// a folder above it opens it too, however its home is written; another's does not
	expect(
		missing({
			allow: [
				"Bash(gbench *)",
				"Bash(git *)",
				"Read(//c/bench/**)",
				"Read(//c/code/**)",
				"Edit(//c/code/**)",
				"Edit(//c/ben/**)",
			],
		}),
	).toEqual([rules[11] as string]);
	// run through npx, the rule names that: one of gbench alone lets nothing through
	const throughNpx = (allow: string[]) => {
		writeFileSync(
			join(folder, ".claude", "settings.json"),
			JSON.stringify({
				permissions: { allow: [...allow, "Bash(git:*)", "Read", "Edit"] },
			}),
		);
		return permissionsMissing(
			{ folder, configFolder },
			folders,
			"npx -y graph-bench@0.2.0",
		);
	};
	expect(throughNpx(["Bash(gbench:*)"])).toEqual([
		"Bash(npx -y graph-bench@0.2.0:*)",
	]);
	for (const rule of ["Bash(npx *)", "Bash(npx -y graph-bench@0.2.0:*)"])
		expect(throughNpx([rule])).toEqual([]);
	expect(missing({ allow: ["Bash(gbench:*)", "Bash(git:*)", "Read"] })).toEqual(
		[rules[9] as string, rules[11] as string],
	);
	// `(*)` opens the project's folder alone
	expect(missing({ allow: ["Bash(*)", "Read(*)", "Edit(*)"] })).toEqual(
		rules.slice(8),
	);
	expect(missing({ defaultMode: "auto" })).toEqual([]);
});

test("the uncommitted files of the folder are named, the experiment's own aside: the original is the last commit", async () => {
	const shop = shopWith();
	writeFileSync(join(shop.folder, "reply.txt"), "not committed");
	expect((await shop.start()).text).toContain(
		"\n  1 file not committed: reply.txt. The original is the last commit, without it\n",
	);
	// it opened on that commit: what changes here since is no question any more
	expect((await shop.start()).text).not.toContain("not committed");
});

test("questions at the step worked on and at the final step: a line for each, the step named", async () => {
	const { answer } = await check(
		{},
		`${FILE}  at the final step: { must not worsen: { sent short: { check: words 2-20 } } }\n`,
	);
	expect(answer.text).toContain(
		"\n  at write: better: says when · must not worsen: kind, length\n  at the final step: sent short\n",
	);
});

test("a recording from before nested tasks were kept: said with the case (T16)", async () => {
	const shop = shopWith({ conversations: 13 });
	const r1 = { graphId: "shop", name: "r1" };
	for (const section of [2, 3]) {
		// the step's own task and state kept three levels down, the levels above it not
		shop.records.state.addCheckpoint(r1, {
			namespace: `chapter:1|section:${section}`,
			checkpointId: `deep-c${section}`,
			step: 0,
			next: ["write"],
			values: {},
			createdAt: "2026-12-19T10:00:00Z",
		});
		shop.records.state.addTaskInput(r1, {
			taskId: `deep-${section}`,
			namespace: `chapter:1|section:${section}`,
			node: "write",
			step: 1,
			input: {},
		});
	}
	await shop.start();
	const answer = await shop.tryIt(shop.worktree("a", "Monday"), {
		cases: "r99",
	});
	expect(answer.text).toContain(
		"13 conversations of shop/write; 1 case cannot be replayed, r1: recorded before nested tasks were kept: record again",
	);
});

test("V5-m8: the count heading a file's faults is the lines listed under it, two faults on one line said as such", async () => {
	const shop = shopWith();
	shop.write(FILE.replace(/see: .*/, 'see: "<fill: what>, <fill: for whom>"'));
	const lines = (await shop.start()).text.split("\n");
	const listed = lines.filter((line) => /^ {2}line \d+:/.test(line));
	expect(listed).toHaveLength(1);
	expect(lines[0]).toBe("experiment.yaml: 2 faults on 1 line");
});

test("V5-m10: the leave list writes ~ for the agent's own home alone; the bench's process home elsewhere is named whole", () => {
	const root = mkdtempSync(join(tmpdir(), "gbench-leave-"));
	const folder = join(root, "app");
	mkdirSync(join(folder, ".claude"), { recursive: true });
	const agentHome = join(root, "agent-home");
	const judgesIn = (home: string) => ({
		judges: join(home, ".graph-bench", "projects", "1a2b", "judges"),
		work: join(root, "app-work"),
		typed: "../app-work",
	});
	const whole = (path: string) =>
		`/${path.replaceAll("\\", "/").replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`)}`;
	// the agent's own home, its configuration under it: ~ is that home
	expect(
		permissionsMissing(
			{ folder, configFolder: join(agentHome, ".claude") },
			judgesIn(agentHome),
		),
	).toContain("Read(~/.graph-bench/projects/1a2b/judges/**)");
	// the bench's process home is not the agent's: never ~, the folder whole
	const named = permissionsMissing(
		{ folder, configFolder: join(agentHome, ".claude") },
		judgesIn(homedir()),
	);
	expect(named.join(" ")).not.toContain("~");
	expect(named).toContain(
		`Read(${whole(join(homedir(), ".graph-bench", "projects", "1a2b", "judges"))}/**)`,
	);
});

test("a step its graph's server doesn't draw is refused with the steps it has, recorded or not; one it draws, or ran, opens (rule 9)", async () => {
	const shop = shopWith();
	const drawn = async () => ["plan", "write", "send", "polish"];
	const planned = (step: string, served = drawn) => {
		shop.write(FILE.replace("shop/write", `shop/${step}`));
		return planOf(shop.records, shop.folder, shop.path, undefined, served);
	};
	expect(await planned("wrte")).toMatchObject({
		refused:
			"experiment.yaml: 1 fault\n  line 4: work_on: shop has no step wrte; its steps: plan, write, send, polish",
	});
	expect(await planned("polish")).toMatchObject({
		plan: { read: { workOn: { step: "polish" } } },
	});
	// it ran, whatever the server draws now; and no server answering, it may be new
	expect(await planned("write", async () => ["plan"])).toHaveProperty("plan");
	expect(await planned("wrte", async () => undefined as never)).toHaveProperty(
		"plan",
	);
	shop.records.close();
});
