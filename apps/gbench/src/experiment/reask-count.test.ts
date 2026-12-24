// m2 (round 2): one re-ask, one count: the judgments `try` says it asks again, and the progress the page shows.
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { Overview } from "./overview";
import { FILE, shopWith } from "./shop.fixture";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";

test("m2: after a reader changed, start says so and judges nothing; try and the progress count the same judgments", async () => {
	const shop = shopWith();
	mkdirSync(join(shop.folder, "readers"), { recursive: true });
	const reader = (body: string) =>
		writeFileSync(
			join(shop.folder, "readers", "own.mjs"),
			`export default ({ nodes: [{ output }] }) => ${body};`,
		);
	reader("output.reply ?? output");
	shop.write(`${FILE}  read: ./readers/own.mjs\n`);
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	reader('"says: " + (output.reply ?? output)');
	const started = await shop.start();
	expect(started.text).toContain(
		"changed: says when, kind: asked of a version when it is tried again, on the replays kept",
	);
	expect(started.next).toEqual(["gbench try v1"]);
	expect(Compare.filesToJudge(shop.records, 1)).toEqual([]);
	shop.context.notes = [];
	const line = shop.tryIt("v1");
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (running && Compare.filesToJudge(shop.records, running.n).length) break;
	}
	// the version's judgments in its box, the original's against itself in its own
	const progress = Overview.of(shop.records)
		.experiments[0]?.versions.map(({ stage }) => stage?.of ?? 0)
		.reduce((sum, of) => sum + of, 0);
	await shop.judged(line);
	const asked = Number(
		/reader changed: (\d+) of \d+ judgments asked again on the replays already kept/.exec(
			shop.context.notes.join("\n"),
		)?.[1],
	);
	delete shop.context.notes;
	expect(asked).toBeGreaterThan(0);
	expect(progress).toBe(asked);
}, 60_000);

test("T143: a reader change that alters one version's outputs alone re-asks those: try and progress say one N of M", async () => {
	const shop = shopWith();
	mkdirSync(join(shop.folder, "readers"), { recursive: true });
	const reader = (body: string) =>
		writeFileSync(
			join(shop.folder, "readers", "own.mjs"),
			`export default ({ nodes: [{ output }] }) => ${body};`,
		);
	reader("output.reply ?? output");
	shop.write(`${FILE}  read: ./readers/own.mjs\n`);
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	// the original's outputs read as before: the original against itself is not asked again
	reader(
		'(output.reply ?? output).startsWith("Monday") ? "says: " + output.reply : (output.reply ?? output)',
	);
	const said =
		/reader changed: (\d+) of (\d+) judgments asked again on the replays already kept \(the rest unchanged\); no new replays/;
	await shop.start();
	shop.context.notes = [];
	const line = shop.tryIt("v1");
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		const running = shop.records.experiments.running();
		if (running && Compare.filesToJudge(shop.records, running.n).length) break;
	}
	const progress = Overview.of(shop.records).experiments[0]?.stage?.of;
	await shop.judged(line);
	const told = said.exec(shop.context.notes.join("\n"));
	delete shop.context.notes;
	const [asked, of] = [Number(told?.[1]), Number(told?.[2])];
	expect(asked).toBeGreaterThan(0);
	expect(asked).toBeLessThan(of);
	expect(progress).toBe(asked);
}, 60_000);

test("a question reworded: what is asked again stands under the answer's head, indented as its other lines", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	shop.write(FILE.replace("the order arrives?", "it comes?"));
	await shop.start();
	const notes: string[] = [];
	await shop.judged(
		inOwnNumbers(tryVerbOf(shop.ways))({ ...shop.context, notes }, {
			verb: "try",
			args: ["v1"],
			typed: "v1",
			flags: {},
			folder: shop.folder,
		} as VerbRequest),
	);
	expect(notes).toEqual([
		expect.stringMatching(/^ {2}reworded: \d+ of \d+ judgments asked again/),
	]);
}, 60_000);

test("V5-m13: a reader edit that re-asks nothing is no change of the questions: no new set, the bar where it was", async () => {
	const shop = shopWith();
	mkdirSync(join(shop.folder, "readers"), { recursive: true });
	const reader = (body: string) =>
		writeFileSync(
			join(shop.folder, "readers", "own.mjs"),
			`export default ({ nodes: [{ output }] }) => ${body};`,
		);
	reader("output.reply ?? output");
	shop.write(`${FILE}  read: ./readers/own.mjs\n`);
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const sets = () =>
		shop.records.experiments.get(1)?.setup.rubrics?.length ?? 1;
	expect(sets()).toBe(1);
	// reads the same of every output: nothing to ask again
	reader("(output.reply ?? output) /* the same, written otherwise */");
	await shop.start();
	expect(sets()).toBe(1);
	// one that reads otherwise is a new set
	reader('"says: " + (output.reply ?? output)');
	await shop.start();
	expect(sets()).toBe(2);
}, 60_000);
