// The records held by another program for longer than a reader waits: the page's thread says 503 and when to ask again, and
// the page's own next ask is answered once they are free (page-apart, 3d).
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { threadServed } from "./thread.fixture";

/** A project's records in SQLite's older journal, the one a program holding the file keeps every reader out of. */
function recordsToHold() {
	const folder = mkdtempSync(join(tmpdir(), "gbench-locked-"));
	const records = Records.open(folder, {
		home: join(folder, "home"),
		clock: () => new Date(),
	});
	records.activity.add({ kind: "event", act: false, text: "one" });
	records.close();
	const file = join(records.project.recordsFolder, "records.sqlite");
	const journal = new Database(file);
	journal.run("PRAGMA journal_mode = DELETE");
	journal.close();
	return { folder, records, file };
}

test("the records held by another program: 503 and when to ask again, answered at the next ask once they are free", async () => {
	const { folder, records, file } = recordsToHold();
	const { at, asked } = await threadServed(undefined, { folder, records });
	const activity = () => fetch(`${at}/api/activity`);
	expect((await activity()).status).toBe(200);

	const other = new Database(file);
	other.run("BEGIN EXCLUSIVE");
	const held = await activity();
	expect([held.status, held.headers.get("retry-after")]).toEqual([503, "1"]);
	// the page itself is there all along
	expect((await fetch(at)).status).toBe(200);

	other.run("ROLLBACK");
	other.close();
	const freed = await activity();
	expect(freed.status).toBe(200);
	expect(await freed.json()).toMatchObject([{ text: "one" }]);
	expect(asked).toEqual([]);
}, 30_000);
