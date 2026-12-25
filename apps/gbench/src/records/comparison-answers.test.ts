// A comparison's answers kept as read until one of its own is written: whatever another process writes, what is read is
// what a fresh reader reads; an answer to one comparison leaves another's as they were.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";
import type { ComparisonSetup } from "./comparisons-records";

const opened = () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-answers-home-"));
	const folder = mkdtempSync(join(tmpdir(), "gbench-answers-"));
	const records = Records.open(folder, { clock: () => new Date(), home });
	const setup = {
		experiment: 1,
		files: [],
		pairs: [],
		threads: {},
	} as unknown;
	for (const _ of [1, 2])
		records.comparisons.add(1, () => setup as ComparisonSetup);
	return {
		records,
		other: new Database(join(records.project.recordsFolder, "records.sqlite")),
	};
};
const answer = (item: string, value = 1) => ({
	from: "f",
	item,
	reading: "q",
	value,
});

test("answers written, overwritten in place or deleted by another process are read as they are", () => {
	const { records, other } = opened();
	const { comparisons } = records;
	expect(comparisons.judged(1, [answer("a"), answer("b")])).toBe(2);
	expect(comparisons.judged(1, [answer("a", 0), answer("c")])).toBe(1);
	const values = () => comparisons.judgements(1).map(({ value }) => value);
	expect(values()).toEqual([1, 1, 1]);
	other.run("UPDATE judgements SET value = 0.5 WHERE item = 'a'");
	expect(values()).toEqual([0.5, 1, 1]);
	other.run(
		"INSERT OR REPLACE INTO judgements (rowid, comparison, from_file, item, reading, value) SELECT rowid, comparison, from_file, item, reading, 0 FROM judgements WHERE item = 'c'",
	);
	expect(values()).toEqual([0.5, 1, 0]);
	other.run("DELETE FROM judgements WHERE item = 'b'");
	expect(values()).toEqual([0.5, 0]);
	other.close();
	records.close();
});

test("an answer to one comparison leaves another's as read", () => {
	const { records } = opened();
	const { comparisons } = records;
	comparisons.judged(1, [answer("a")]);
	const before = comparisons.judgements(1);
	comparisons.judged(2, [answer("a")]);
	expect(comparisons.judgements(1)).toBe(before);
	expect(comparisons.get(1)).toBe(comparisons.get(1) as never);
	records.close();
});
