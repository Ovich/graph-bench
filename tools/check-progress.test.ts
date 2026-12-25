import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { greenIn, progressIn, redFiles, treeName } from "./check-progress.mjs";
import { git } from "./git.mjs";

const scratch = () => mkdtempSync(join(tmpdir(), "gb-progress-"));

test("a check goes on only in the checkout it was made in; one begun anew forgets its parts; a red test stays named", () => {
	const file = join(scratch(), "check.json");
	const first = progressIn(file, "a", false);
	first.begin("unit");
	first.red("unit", ["one", "two"]);
	first.note("unit", { isGood: true });
	const again = progressIn(file, "a", true);
	expect(again.isGoingOn).toBe(true);
	expect(again.begin("unit")).toMatchObject({
		isGood: true,
		wasRed: ["one", "two"],
	});
	expect(progressIn(file, "b", true).isGoingOn).toBe(false);
	expect(progressIn(file, "b", true).begin("unit").isGood).toBe(false);
	expect(progressIn(file, "a", false).begin("unit").wasRed).toEqual([]);
});

test("a checkout's name follows what is not committed, new files too", () => {
	const folder = scratch();
	git(folder, "init", "-q");
	writeFileSync(join(folder, "a.txt"), "one");
	git(folder, "add", ".");
	git(
		folder,
		"-c",
		"user.name=t",
		"-c",
		"user.email=t@t",
		"commit",
		"-qm",
		"one",
	);
	const names = [treeName(folder)];
	writeFileSync(join(folder, "a.txt"), "two");
	names.push(treeName(folder));
	writeFileSync(join(folder, "b.txt"), "new");
	names.push(treeName(folder));
	expect(new Set(names).size).toBe(3);
	expect(treeName(folder)).toBe(names[2] as string);
});

test("the red files of a run are named only when its report accounts for every failure", () => {
	const report =
		'<testcase name="a" file="x\\a.test.ts" /><testcase name="b" file="x\\b.test.ts"><failure/></testcase>';
	expect(redFiles(report, " 1 pass\n 1 fail\n")).toEqual(["x/b.test.ts"]);
	expect(redFiles(report, " 1 pass\n 2 fail\n")).toBeUndefined();
	expect(redFiles(report, " 1 fail\n 1 error\n")).toBeUndefined();
	expect(redFiles("", "")).toBeUndefined();
});

test("what an e2e run saw through: the green ones", () => {
	const file = join(scratch(), "e2e.jsonl");
	expect(greenIn(file)).toEqual([]);
	writeFileSync(
		file,
		'{"name":"a","isGood":true}\n{"name":"b","isGood":false}\n',
	);
	expect(greenIn(file)).toEqual(["a"]);
});
