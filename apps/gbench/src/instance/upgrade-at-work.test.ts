// UP-1, UP-2: a bench upgrading its records is at work, never one that did not start: a command waits for it longer than
// for any other, and past that says for how long it has been; what the upgrade removed, and where the copy is, is said
// once, on the first answer after it, whichever command that is.
import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { instanceLines } from "../doctor/standing-lines";
import { folderHash } from "../lib/folder-hash";
import { Records } from "../records";
import { setupOf } from "../records/recorded-fixture";
import { Instance, verbFailureAnswer } from ".";
import { INSTANCE_UPGRADE_WAIT_MS, INSTANCE_WAITS_LIMIT_MS } from "./consts";
import { canonicalFolder, readInstanceRecord } from "./instance-record";

const entry = join(import.meta.dir, "..", "main.ts");
const SET = ["GBENCH_HOME", "GBENCH_NO_HUB", "GBENCH_NO_DISCOVER"] as const;
const SLOWED = ["BUN_OPTIONS", "SLOW_UPGRADE_MS"] as const;
const saved = [...SET, ...SLOWED].map(
	(name) => [name, process.env[name]] as const,
);
const served: string[] = [];
afterEach(async () => {
	for (const folder of served.splice(0)) await Instance.stop(folder);
	for (const [name, value] of saved)
		if (value === undefined) delete process.env[name];
		else process.env[name] = value;
});

/** A project whose records are of schema 11, holding these, its upgrade slowed by `slowMs`. */
function olderRecords(
	held: { experiments: number; drafts: number },
	slowMs: number,
) {
	const scratch = mkdtempSync(join(tmpdir(), "gbench-upgrade-"));
	process.env.GBENCH_HOME = join(scratch, "home");
	process.env.GBENCH_NO_HUB = "1";
	process.env.GBENCH_NO_DISCOVER = "1";
	mkdirSync(join(scratch, "project"));
	const folder = canonicalFolder(join(scratch, "project"));
	const records = Records.open(folder, { clock: () => new Date() });
	for (let n = 0; n < held.experiments; n++)
		records.experiments.add("Warmer?", setupOf([]));
	for (let n = 0; n < held.drafts; n++)
		records.setups.put({
			path: join(folder, `draft-${n}.yaml`),
			file: `draft-${n}.yaml`,
			graph: "agent",
			at: new Date().toISOString(),
			done: 1,
			drafted: { at: new Date().toISOString() },
			questions: { written: 0, of: 1, better: 0, mustNotWorsen: 0 },
			budget: {},
		});
	const { recordsFolder } = records.project;
	records.close();
	const raw = new Database(join(recordsFolder, "records.sqlite"));
	raw.run("UPDATE schema_version SET version = 11");
	raw.close();
	const fixture = join(import.meta.dir, "fixtures", "slow-upgrade.ts");
	process.env.BUN_OPTIONS = `--preload=${fixture.replaceAll("\\", "/")}`;
	process.env.SLOW_UPGRADE_MS = String(slowMs);
	served.push(folder);
	return { folder, copy: join(recordsFolder, "records-schema11.sqlite") };
}

const started = (folder: string, ...args: string[]) =>
	Bun.spawn(["bun", entry, ...args], {
		cwd: folder,
		env: process.env,
		stdout: "pipe",
		stderr: "pipe",
		windowsHide: true,
	});
async function said(folder: string, ...args: string[]) {
	const ran = started(folder, ...args);
	const [text] = await Promise.all([
		new Response(ran.stdout).text(),
		new Response(ran.stderr).text(),
	]);
	return { text, exit: await ran.exited };
}

/** What a command says that waits `ms` for an upgrade at work. */
const cutOffAfter = async (folder: string, ms: number) =>
	verbFailureAnswer(
		await Instance.startOrJoin(
			folder,
			performance.now() +
				ms -
				(INSTANCE_UPGRADE_WAIT_MS - INSTANCE_WAITS_LIMIT_MS),
		).then(
			() => new Error("it did not wait"),
			(error: unknown) => error,
		),
		"gbench://project",
		["show", "exp:1"],
	);

const REMOVED =
	"records upgraded, schema 11 → 12: 2 experiments and 1 draft made before it are removed; runs, calls, recordings and labs stay, and what the experiments cost still counts on the budget";

test("UP-1: two commands during an upgrade say it is at work and for how long; one that waits longer is answered", async () => {
	const { folder, copy } = olderRecords({ experiments: 2, drafts: 1 }, 9_000);
	const first = await cutOffAfter(folder, 3_500);
	const { pid } = readInstanceRecord(folder) ?? {};
	const doctorLine = instanceLines(await Instance.read(folder));
	const second = await cutOffAfter(folder, 1_500);
	for (const { text, exit, next } of [first, second]) {
		expect(text).toMatch(
			new RegExp(
				`^the bench is upgrading its records, schema 11 → 12 \\(pid ${pid}\\): at work for \\d+ s so far, nothing is lost; the same line waits for it: run it again$`,
			),
		);
		expect(exit).toBe(EXIT.stillRunning);
		expect(next).toEqual(["gbench show exp:1"]);
	}
	expect(second.text).not.toBe(first.text);
	expect(doctorLine[0]).toMatch(
		/^instance {2}port \d+ {2}upgrading its records, schema 11 → 12 \(pid \d+\): at work for \d+ s so far, nothing is lost$/,
	);
	// UP-2: both were cut off; the next answer says it, whichever verb's, the one after does not
	const answered = await said(folder, "show", "@interrupted");
	expect(answered.exit).toBe(0);
	expect(answered.text).toContain(REMOVED);
	expect(answered.text).toMatch(
		new RegExp(
			`the records as they were: ${copy.replaceAll("\\", "\\\\")}, kept until \\d{4}-\\d\\d-\\d\\d$`,
			"m",
		),
	);
	// the one bench that upgraded them, never a second beside it
	expect(readInstanceRecord(folder)?.pid).toBe(pid as number);
	for (const args of [["show", "@interrupted"], [], ["doctor"]])
		expect((await said(folder, ...args)).text).not.toContain(
			"records upgraded",
		);
}, 90_000);

test("UP-2: a command that ends while it starts the bench cuts nothing: the next one says what the upgrade removed", async () => {
	const { folder } = olderRecords({ experiments: 2, drafts: 1 }, 4_000);
	const starting = started(folder, "show", "@interrupted");
	while (!readInstanceRecord(folder)?.pid) await Bun.sleep(50);
	starting.kill();
	await starting.exited;
	const bare = await said(folder);
	expect(bare.text.split("\n")[0]).toStartWith("graph-bench ");
	expect(bare.text).toContain(REMOVED);
	expect((await said(folder)).text).not.toContain("records upgraded");
}, 60_000);

test("UP-2: an upgrade that removes no experiment says no word of one", async () => {
	const { folder } = olderRecords({ experiments: 0, drafts: 0 }, 0);
	const { text, exit } = await said(folder, "show", "@interrupted");
	expect(exit).toBe(0);
	expect(text).not.toContain("experiment");
	expect(text).not.toContain("records upgraded");
}, 60_000);

test("UP-1: an upgrade's bench killed, its pid another program's since: nothing is waited for, the bench starts", async () => {
	const { folder } = olderRecords({ experiments: 0, drafts: 0 }, 0);
	const other = Bun.spawn(["bun", "-e", "await Bun.sleep(60_000)"], {
		windowsHide: true,
	});
	try {
		const instances = join(process.env.GBENCH_HOME as string, "instances");
		mkdirSync(instances, { recursive: true });
		writeFileSync(
			join(instances, `${folderHash(folder)}.busy.json`),
			JSON.stringify({
				pid: other.pid,
				upgrade: { schemas: "11 → 12", since: Date.now() - 60_000 },
			}),
		);
		expect((await said(folder, "show", "@interrupted")).exit).toBe(0);
	} finally {
		other.kill();
	}
}, 60_000);
