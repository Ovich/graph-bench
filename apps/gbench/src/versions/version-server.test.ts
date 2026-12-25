// T96 #9: a version's server is stopped by its PID only while the system says that PID started when the server did;
// a program given the PID since is never ended, even when its command line names the server's port.
import { afterAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { processIsAlive } from "../lib/process-alive";
import { endProcessTree, treeStopLine } from "../lib/process-tree";
import { Records, type VersionRecord } from "../records";
import { runFolderOf, stopVersion } from "./version-server";

const root = mkdtempSync(join(tmpdir(), "gbench-version-stop-"));
const records = Records.open(join(root, "repo"), {
	home: join(root, "home"),
	clock: () => new Date(),
});
/** A port in this suite's range that nothing serves: the stop waits on it free at once. */
const PORT = 47_817;
const version = {
	name: "v1",
	ref: "v1",
	commit: "0".repeat(40),
	worktree: join(root, "wt"),
	original: false,
	port: PORT,
	copied: [],
	added: new Date().toISOString(),
} satisfies Omit<VersionRecord, "pid">;
/** A program that names the port on its command line, as any program may. */
const squatter = () =>
	Bun.spawn(
		[process.execPath, "-e", "setInterval(() => {}, 1000)", String(PORT)],
		{ windowsHide: true },
	).pid;
const recordStarted = (pid: number, since: number) =>
	records.meta.set(
		`started:${runFolderOf(records, version)}`,
		`${pid} ${since}`,
	);

afterAll(() => {
	records.close();
	rmSync(root, { recursive: true, force: true });
});

test("a PID the system says started after the server did is a later program's: never ended, its command line naming the port or not", async () => {
	const pid = squatter();
	await Bun.sleep(300);
	recordStarted(pid, Date.now() - 10 * 60_000);
	await stopVersion(records, { ...version, pid });
	expect(processIsAlive(pid)).toBe(true);
	// a server recorded with no start kept: not ended either
	records.meta.set(`started:${runFolderOf(records, version)}`, "");
	await stopVersion(records, { ...version, pid });
	expect(processIsAlive(pid)).toBe(true);
	await endProcessTree(pid);
});

test("the server's own PID, started when it was recorded, is ended", async () => {
	const pid = squatter();
	await Bun.sleep(300);
	recordStarted(pid, Date.now());
	await stopVersion(records, { ...version, pid });
	expect(processIsAlive(pid)).toBe(false);
});

test("T114 R3: a server an older gbench started (no start kept) still serving: never ended nor waited on, the person told once how to stop it", async () => {
	const serving = Bun.serve({
		hostname: "127.0.0.1",
		port: 47_751,
		fetch: () => new Response("ok"),
	});
	const older = { ...version, name: "v-older", port: 47_751, pid: process.pid };
	records.meta.set(`started:${runFolderOf(records, older)}`, "");
	const askedAt = performance.now();
	await stopVersion(records, older);
	expect(performance.now() - askedAt).toBeLessThan(5_000);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBe(
		`version server pid ${process.pid} was started by an older gbench and is not stopped by this one: it still holds port 47751 and its files are kept, so this version starts again only once it ends; stop it: ${treeStopLine(process.pid)}`,
	);
	await stopVersion(records, older);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toBeUndefined();
	await serving.stop(true);
});

test("T117c: an older gbench's server still serving keeps the files it runs from; its port said held", async () => {
	const serving = Bun.serve({
		hostname: "127.0.0.1",
		port: 47_752,
		fetch: () => new Response("ok"),
	});
	const older = {
		...version,
		name: "v-older-copies",
		original: true,
		worktree: join(root, "wt-older"),
		port: 47_752,
		pid: process.pid,
		copied: [".env"],
	};
	const folder = runFolderOf(records, older);
	mkdirSync(folder, { recursive: true });
	writeFileSync(join(folder, ".env"), "KEY=1\n");
	records.meta.set(`started:${folder}`, "");
	await stopVersion(records, older);
	expect(existsSync(join(folder, ".env"))).toBe(true);
	expect(Records.takeSaidOnce(records.project.recordsFolder)).toContain(
		"it still holds port 47752 and its files are kept",
	);
	await serving.stop(true);
});
