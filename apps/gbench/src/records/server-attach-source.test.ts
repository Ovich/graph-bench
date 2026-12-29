// field-019#D7: the servers table's attach source, added to an older database and kept by later writes.
import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from ".";

function folderAndHome() {
	const home = mkdtempSync(join(tmpdir(), "gbench-attach-source-"));
	const folder = join(home, "project");
	mkdirSync(folder);
	return { home, folder };
}

test("a v6 database without the columns gets them, its old rows reading as attached before 0.1.9", () => {
	const { home, folder } = folderAndHome();
	const first = Records.open(folder, { home, clock: () => new Date() });
	const path = join(first.project.recordsFolder, "records.sqlite");
	first.close();
	const raw = new Database(path);
	raw.run("DROP TABLE servers");
	raw.run("DROP TABLE checkout_servers");
	raw.run("DROP TABLE checkout_graphs");
	raw.run(
		"CREATE TABLE servers (url TEXT PRIMARY KEY, language TEXT NOT NULL, state TEXT NOT NULL, since TEXT NOT NULL)",
	);
	raw.run(
		"INSERT INTO servers VALUES ('http://127.0.0.1:2024', 'js', 'up', '2026-12-01T00:00:00Z')",
	);
	raw.close();
	const reopened = Records.open(folder, { home, clock: () => new Date() });
	expect(reopened.servers.list()).toEqual([
		{
			url: "http://127.0.0.1:2024",
			language: "js",
			state: "up",
			since: "2026-12-01T00:00:00Z",
		},
	]);
	reopened.close();
});

test("the first attach's source and time are kept by every later write of the row, but the start probe's, attached on purpose since", () => {
	const { home, folder } = folderAndHome();
	let now = new Date("2026-12-10T10:00:00Z");
	const records = Records.open(folder, { home, clock: () => now });
	const url = "http://127.0.0.1:2024";
	records.servers.upsert({
		url,
		language: "js",
		state: "up",
		attachedBy: "probe",
	});
	now = new Date("2026-12-10T11:00:00Z");
	records.servers.upsert({ url, language: "js", state: "cant-reach" });
	records.servers.upsert({
		url,
		language: "js",
		state: "up",
		attachedBy: "attach",
	});
	expect(records.servers.list()[0]).toMatchObject({
		attachedBy: "attach",
		attachedAt: "2026-12-10T10:00:00.000Z",
		state: "up",
	});
	records.close();
});
