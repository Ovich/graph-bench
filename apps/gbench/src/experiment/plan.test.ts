// What `start` says before anything is spent: the file held against what was recorded, every fault at its line; which
// conversations are worked on and which held back; what they can settle; what it would ask the person.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { permissionsMissing } from "./permissions";
import { FILE, shopWith } from "./shop.fixture";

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
	expect(answer.text.split("\n")).toEqual([
		"shop/write · 12 cases · 1 run left out, no model called there",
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
		"8 cases from 4 conversations: no result can be read on fewer than 6; record 2 more",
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
		"line 4: work_on: no recorded run of store: record some first",
	);
	expect(await why(FILE.replace("recording: 1", "recording: 7"))).toContain(
		"line 6: cases: no run of shop there; its recordings: 1",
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

test("what would stop to ask the person: the rules Claude Code lacks, from its settings; none where it asks nothing", () => {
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
