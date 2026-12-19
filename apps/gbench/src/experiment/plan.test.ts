// What `start` says before anything is spent: the file held against what was recorded, every fault at its line; which
// conversations are worked on and which held back; what they can settle; what it would ask the person.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Versions } from "../versions";
import { permissionsMissing } from "./permissions";
import { planOf } from "./plan";
import { FILE, shopWith } from "./shop.fixture";
import { startVerbOf } from "./start-verb";

const check = async (
	made: Parameters<typeof shopWith>[0],
	text: string = FILE,
) => {
	const shop = shopWith(made);
	shop.write(text);
	return { shop, answer: await shop.start({ check: true }) };
};

test("--check: the cases, the split, what they can settle and what it costs; nothing sent, nothing kept", async () => {
	const { shop, answer } = await check({ conversations: 13, silent: [13] });
	expect(answer.exit).toBe(0);
	const { commit = "" } = Versions.refNamed(shop.folder, "main") ?? {};
	expect(answer.text.split("\n")).toEqual([
		"shop/write · 12 cases · 1 run left out, no model called there",
		"  r1, r2, r3, r4, r5, r6, r7, r8, r9, r10, r11, r12",
		`  the original: this checkout's HEAD, branch main · ${commit.slice(0, 7)} "the shop"`,
		"  6 to work on: only a version that wins on all 6 can read better · 6 held back: one confirmation",
		"  better: says when · must not worsen: kind, length",
		"  costs about $0.018 for the original, then $0.018 a version; never more than the budget: left $50.00",
	]);
	expect(answer.next[0]).toMatch(/^gbench start .*experiment\.yaml/);
	expect(shop.sent).toEqual([]);
	expect(shop.records.experiments.list()).toEqual([]);
	expect(shop.records.cases.list()).toEqual([]);
});

test("the split counts conversations, not turns: a third held back and at least six; from 6 to 11 none, under 6 refused with how many to record", async () => {
	const split = async (conversations: number, turns = 1) => {
		const { answer } = await check({
			conversations: conversations * turns,
			threadOf: (n) => `thread-${Math.ceil(n / turns)}`,
		});
		return [
			answer.exit,
			answer.text.match(/(\d+) to work on/)?.[1],
			answer.text.match(/(\d+) held back/)?.[1],
		];
	};
	expect(await split(30)).toEqual([0, "20", "10"]);
	expect(await split(12)).toEqual([0, "6", "6"]);
	expect(await split(11)).toEqual([0, "11", undefined]);
	expect(await split(12, 2)).toEqual([0, "6", "6"]);
	const few = await check({ conversations: 8, threadOf: (n) => `t${n % 4}` });
	expect(few.answer.exit).toBe(2);
	expect(few.answer.text).toContain(
		"8 cases from 4 conversations. No result can be read on fewer than 6: record at least 2 more",
	);
	expect(few.answer.next[0]).toBe("gbench record on");
});

test("every fault against what was recorded, at once and at its line", async () => {
	const { answer } = await check(
		undefined,
		FILE.replace("shop/send", "shop/post")
			.replace("words 2-12", "wordz 10-45")
			.replace("[write, send]", "[send]")
			.replace("claude-haiku-5-5", "claude-opus-5-5")
			.concat("  disputed: [r99]\n  read: nothing-there\n"),
	);
	expect(answer.exit).toBe(2);
	expect(answer.next).toHaveLength(1);
	const lines = answer.text.split("\n");
	expect(lines[0]).toBe("experiment.yaml: 6 faults");
	expect(lines.slice(1).map((line) => line.trim().slice(0, 60))).toEqual([
		expect.stringContaining("line 3: final: no step post in shop; its steps: "),
		expect.stringContaining(
			"line 11: must not worsen › length: check wordz: no",
		),
		expect.stringContaining("line 12: may pay for: write called claude-haiku"),
		expect.stringContaining("line 13: safe to replay: write runs at every"),
		expect.stringContaining("line 14: disputed: no case r99"),
		expect.stringContaining("line 15: read: "),
	]);
});

test("a graph, a recording or a file that is not there says what there is", async () => {
	const why = async (text: string) =>
		(await check(undefined, text)).answer.text;
	expect(await why(FILE.replaceAll("shop/", "store/"))).toContain(
		"line 4: work_on: no recorded run of store; the graphs with recorded runs: shop",
	);
	expect(await why(FILE.replace("recording: 1", "recording: 7"))).toContain(
		"line 6: cases: recording 7 holds no run of shop; its recordings: 1",
	);
	expect(await why(FILE.concat("  references: held.yaml\n"))).toContain(
		"line 14: references: held.yaml: ",
	);
	const shop = shopWith();
	writeFileSync(
		join(shop.folder, "held.yaml"),
		"r1: [Monday]\nr77: [Friday]\n",
	);
	shop.write(FILE.concat("  references: held.yaml\n"));
	expect((await shop.start({ check: true })).text).toContain(
		"held.yaml: no case r77; the cases: r1, ",
	);
});

test("conversations an earlier experiment holds back never change side: told by whom, and how many new ones it takes", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const heldBack = shop.records.experiments.get(1)?.setup.cases?.test ?? [];
	expect(heldBack).toHaveLength(8);
	const threads = (names: readonly string[]) =>
		FILE.replace(
			"{ recording: 1 }",
			`{ threads: [${names.map((name) => name.replace("r", "thread-")).join(", ")}] }`,
		);
	shop.write(threads(heldBack as string[]));
	const none = await shop.start({ check: true });
	expect(none.exit).toBe(2);
	expect(none.text).toBe(
		"8 cases from 8 conversations, all held back by exp:1: none left to work on. No result can be read on fewer than 6: record at least 6 new ones",
	);
	shop.write(threads([...(heldBack as string[]), ...shop.cases().slice(0, 2)]));
	expect((await shop.start({ check: true })).text).toBe(
		"10 cases from 10 conversations, 8 held back by exp:1: 2 left to work on. No result can be read on fewer than 6: record at least 4 new ones",
	);
	// six new ones, beside the recording those came from
	shop.record(6);
	shop.write(FILE.replace("recording: 1", "recording: [1, 2]"));
	const both = await shop.start({ check: true });
	expect(both.exit).toBe(0);
	expect(both.text).toContain("shop/write · 30 cases");
	expect(both.text).toContain("and 10 more");
	shop.write(FILE.replace("recording: 1", "recording: [1, 2, 9]"));
	expect((await shop.start({ check: true })).text).toContain(
		"line 6: cases: recording 9 holds no run of shop; its recordings: 1, 2",
	);
});

test("a thread the file names and nobody recorded, or that never came to the step, is a fault; the start of an id does for it", async () => {
	const id = (n: number) => `00${n % 2}${String(n).padStart(5, "0")}-aaaa-bbbb`;
	const shop = shopWith({ conversations: 7, threadOf: id });
	const told = async (...ids: string[]) => {
		shop.write(
			FILE.replace("{ recording: 1 }", `{ threads: ["${ids.join('", "')}"] }`),
		);
		return await shop.start({ check: true });
	};
	const all = [1, 2, 3, 4, 5, 6].map(id);
	expect((await told(...all)).exit).toBe(0);
	expect((await told(...all.map((each) => each.slice(0, 8)))).exit).toBe(0);
	const unknown = await told(...all, "0099-none");
	expect(unknown.exit).toBe(2);
	expect(unknown.text).toContain(
		"line 6: cases: no thread 0099-none; its threads: ",
	);
	shop.records.runs.create({
		graphId: "shop",
		name: "r99",
		runId: "run-r99",
		threadId: "idle-thread",
		startedBy: "graph-bench",
		byBench: true,
		worktree: "",
		commit: "",
	});
	expect((await told(...all, "idle-thread")).text).toContain(
		"line 6: cases: thread idle-thread holds no input of write",
	);
});

test("what versions are measured from is said; no such branch is a fault, and a version's own commit is told", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", "Monday it comes");
	await shop.judged(shop.tryIt(worktree));
	const commit = shop.records.versions.get("v2")?.commit.slice(0, 7);
	const line = (text: string) =>
		text.split("\n").find((each) => each.includes("the original: "));
	expect(line((await shop.start({ check: true })).text)).toMatch(
		/^ {2}the original: pinned when it started · [0-9a-f]{7} "the shop"$/,
	);
	shop.write(`${FILE}  original: a\n`);
	expect(line((await shop.start({ check: true })).text)).toBe(
		`  the original: a · ${commit} "it says: Monday it comes" · this is v2's own commit: versions would be measured against v2; name another with original: <branch or commit>`,
	);
	shop.write(`${FILE}  original: no-such\n`);
	const wrong = await shop.start({ check: true });
	expect(wrong.exit).toBe(2);
	expect(wrong.text).toContain(
		"line 14: original: no branch or commit no-such",
	);
	// another file, started from the version's own worktree with no original named
	const inside = join(worktree, "other.yaml");
	writeFileSync(inside, FILE);
	const standing = planOf(shop.records, worktree, inside);
	expect("plan" in standing && standing.plan.told[0]).toContain(
		"this checkout's HEAD, branch a",
	);
	expect("plan" in standing && standing.plan.told[0]).toContain(
		"this is v2's own commit",
	);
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
			`export const nodes = ["write"];\nexport default (${text}) => null;\n`,
		);
		shop.write(
			`${FILE.replace("length: { check: words 2-12 }", "days: { check: days }")}  references: held.yaml\n`,
		);
		return shop.start({ check: true });
	};
	const told = await reading("{ nodes }");
	expect(told.exit).toBe(0);
	expect(told.text).toContain(
		"held.yaml: 2 of 12 cases covered, not r3, r4, r5, r6, r7, r8, r9, r10, r11, r12; no check here reads it",
	);
	expect((await reading("{ nodes, reference }")).text).not.toContain(
		"no check here reads it",
	);
});

test("what would stop to ask the person: the rules Claude Code lacks, from its settings; none where it asks nothing", async () => {
	const root = mkdtempSync(join(tmpdir(), "gbench-permissions-"));
	const [folder, configFolder] = [join(root, "app"), join(root, "claude")];
	mkdirSync(join(folder, ".claude"), { recursive: true });
	mkdirSync(configFolder);
	const judges = "C:\\bench\\judges\\1a2b";
	const missing = (permissions?: unknown) => {
		writeFileSync(
			join(folder, ".claude", "settings.json"),
			JSON.stringify(permissions ? { permissions } : {}),
		);
		return permissionsMissing({ folder, configFolder }, judges);
	};
	const rules = [
		"Bash(gbench:*)",
		"Read(//c/bench/judges/1a2b/**)",
		"Edit(//c/bench/judges/1a2b/**)",
	];
	expect(missing()).toEqual(rules);
	// told as something to pass on, never as something to allow itself
	const shop = shopWith();
	const said = startVerbOf()(shop.context, {
		verb: "start",
		args: [shop.path],
		flags: { check: true },
		folder: shop.folder,
		agentConfig: configFolder,
	});
	const { text } = await said;
	expect(text).toContain(
		"the judging agent will ask for permission on these; tell the person: Bash(gbench:*), Read(",
	);
	expect(text).not.toMatch(/prompts off|settings\.json/);
	expect(missing({ allow: rules })).toEqual([]);
	// a folder above it opens it too, however its home is written; another's does not
	expect(
		missing({
			allow: ["Bash(gbench *)", "Read(//c/bench/**)", "Edit(//c/ben/**)"],
		}),
	).toEqual([rules[2] as string]);
	expect(missing({ allow: ["Bash(gbench:*)", "Read"] })).toEqual([
		rules[2] as string,
	]);
	expect(missing({ defaultMode: "auto" })).toEqual([]);
});
