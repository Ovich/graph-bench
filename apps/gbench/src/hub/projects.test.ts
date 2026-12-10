// The index's listing (index slice #1242 §4.1, §9): every home, running, stopped, gone, newer, a record with no home;
// the bench home's size; no git; a dead bench's stale running row is not running.
import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { folderSize } from "../lib/folder-size";
import { forgetSizes, listProjects } from "./projects";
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
		lastRun: { graph: "review", run: "r1" },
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
	expect(listing.projects[0]?.state).toBe("running");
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
	});
});
