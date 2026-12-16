// The index's listing (index slice #1242 §4.1, §9): every home, running, stopped, gone, newer, a record with no home;
// the bench home's size; no git; a dead bench's stale running row is not running.

import { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { folderSize } from "../lib/folder-size";
import { byProjectName, forgetSizes, listProjects } from "./projects";
import { projectsText } from "./projects-text";
import { testHome } from "./test-homes";

test("lists each kind of home correctly, and the whole bench home's size", async () => {
	forgetSizes();
	const home = testHome();
	const running = home.project("alpha", {
		pid: 111,
		port: 47_201,
		runs: [
			{ graph: "agent", run: "r1", startedAt: "2026-12-01T00:01:00.000Z" },
			{
				graph: "review",
				run: "r1",
				startedAt: "2026-12-01T00:05:00.000Z",
				status: "running",
			},
		],
	});
	const stopped = home.project("beta", { pid: null, port: 47_202 });
	const gone = home.project("gamma", { pid: 333, gone: true });
	const newer = home.project("delta", { newer: true });
	const orphan = home.project("epsilon", { noRecord: true });
	home.recordOnly("0000000000000000", join(home.userHome, "nowhere"));
	const spawned = spyOn(Bun, "spawnSync");
	const listing = await listProjects(home.benchHome, {
		answers: async (record) => record.pid === 111,
	});
	expect(spawned).not.toHaveBeenCalled();
	spawned.mockRestore();
	const byKey = Object.fromEntries(listing.projects.map((p) => [p.key, p]));
	expect(byKey[running.key]).toMatchObject({
		name: "alpha",
		state: "running",
		graphRunning: true,
		runs: 2,
		url: "http://localhost:47201/",
		lastRun: { graph: "review", run: "r1", status: "running" },
		folderGone: false,
	});
	expect(byKey[stopped.key]).toMatchObject({
		state: "stopped",
		graphRunning: false,
	});
	expect(byKey[gone.key]).toMatchObject({ state: "gone", folderGone: true });
	expect(byKey[newer.key]).toMatchObject({
		newer: true,
		runs: 0,
		lastRun: null,
	});
	expect(byKey[orphan.key]).toMatchObject({
		name: orphan.key,
		folder: null,
		folderGone: true,
		state: "gone",
	});
	expect(byKey["0000000000000000"]).toMatchObject({
		bytes: 0,
		folderGone: true,
	});
	expect(listing.totalBytes).toBe(folderSize(home.benchHome));
	const sum = listing.projects.reduce((total, p) => total + p.bytes, 0);
	expect(listing.totalBytes).toBeGreaterThanOrEqual(sum);
	expect(projectsText(listing)).toContain("a graph is running");
});

test("a stale running row of a dead bench lists graphRunning false and state stopped", async () => {
	forgetSizes();
	const home = testHome();
	const stale = home.project("stale", {
		pid: 999_999,
		runs: [
			{
				graph: "agent",
				run: "r1",
				startedAt: "2026-12-01T00:01:00.000Z",
				status: "running",
			},
		],
	});
	const listing = await listProjects(home.benchHome, {
		answers: async () => false,
	});
	expect(listing.projects.find((p) => p.key === stale.key)).toMatchObject({
		state: "stopped",
		graphRunning: false,
		lastRun: { run: "r1", status: "unknown" },
	});
	expect(projectsText(listing)).toContain("· unknown");
});

test("rows keep a fixed order, by name then key: a purge, a stop or a refresh never moves them", async () => {
	forgetSizes();
	const home = testHome();
	const zeta = home.project("Zeta", {
		pid: 1,
		port: 47_301,
		runs: [{ graph: "g", run: "r1", startedAt: "2026-12-09T00:00:00.000Z" }],
	});
	const alpha = home.project("alpha", { pid: null, port: 47_302 });
	const beta = home.project("Beta", {
		pid: 2,
		port: 47_303,
		runs: [{ graph: "g", run: "r1", startedAt: "2026-12-10T00:00:00.000Z" }],
	});
	const order = (listing: Awaited<ReturnType<typeof listProjects>>) =>
		listing.projects.map((p) => p.key);
	const before = order(
		await listProjects(home.benchHome, { answers: async (r) => r.pid === 1 }),
	);
	expect(before).toEqual([alpha.key, beta.key, zeta.key]);
	// a purge empties beta (its runs and size go), another bench answers: the order stays
	const records = new Database(
		join(home.benchHome, "projects", beta.key, "records.sqlite"),
	);
	records.run("DELETE FROM runs");
	records.close();
	forgetSizes();
	const after = order(
		await listProjects(home.benchHome, { answers: async (r) => r.pid === 2 }),
	);
	expect(after).toEqual(before);
});

test("byProjectName compares names case-insensitively, then keys", () => {
	const entry = (name: string, key: string) =>
		({ name, key }) as Parameters<typeof byProjectName>[0];
	const rows = [entry("b", "2"), entry("A", "9"), entry("a", "1")];
	expect(rows.sort(byProjectName).map((r) => r.key)).toEqual(["1", "9", "2"]);
});
