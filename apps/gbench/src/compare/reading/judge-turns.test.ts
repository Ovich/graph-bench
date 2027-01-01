import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inPlace, LINE_MARKS, Records } from "../../records";
import { handedIn } from "./judge-turns";

test("the files handed out are parsed once for the same list, whoever asks, and read again once another is written", () => {
	const folder = mkdtempSync(join(tmpdir(), "gbench-handed-"));
	const records = Records.open(folder, {
		home: join(folder, "home"),
		clock: () => new Date(),
	});
	const keep = (where: typeof records, ...paths: string[]) =>
		where.meta.set(
			LINE_MARKS.handedOut,
			JSON.stringify(paths.map((path) => [path, { at: 1, times: 1 }])),
		);
	expect(handedIn(records).size).toBe(0);
	keep(records, "one");
	const first = handedIn(records);
	expect([...first.keys()]).toEqual(["one"]);
	records.meta.set("another key", "written");
	expect(handedIn(records)).toBe(first);
	keep(records, "one", "two");
	expect([...handedIn(records).keys()]).toEqual(["one", "two"]);

	const beside = inPlace(records, "beside");
	expect(handedIn(beside).size).toBe(0);
	keep(beside, "three");
	expect([...handedIn(beside).keys()]).toEqual(["three"]);
	expect([...handedIn(records).keys()]).toEqual(["one", "two"]);
	records.close();
});
