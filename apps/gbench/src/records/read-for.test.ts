// What a command reads of the records beside a running bench: closed at once, as a connection left open is closed by the
// command's end, which then held the records' write lock for seconds.
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";

test("a command's read gives what it took, and its connection is closed, also when it throws", () => {
	const home = mkdtempSync(join(tmpdir(), "gbench-read-for-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	const servers = (records: { servers: { list: () => unknown[] } }) =>
		records.servers.list();
	expect(Records.readFor(folder, { home }, servers)).toBeUndefined();
	const bench = Records.open(folder, { home, clock: () => new Date() });
	bench.servers.upsert({
		url: "http://localhost:47999",
		language: "js",
		state: "up",
	});
	let held: Parameters<typeof servers>[0] | undefined;
	const read = Records.readFor(folder, { home }, (records) => {
		held = records;
		return servers(records);
	});
	expect(read).toHaveLength(1);
	expect(() => held && servers(held)).toThrow();
	expect(() =>
		Records.readFor(folder, { home }, (records) => {
			held = records;
			throw new Error("broken off");
		}),
	).toThrow("broken off");
	expect(() => held && servers(held)).toThrow();
	bench.close();
});
