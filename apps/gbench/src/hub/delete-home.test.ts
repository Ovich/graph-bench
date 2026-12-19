// Deleting a dead home (index slice #1242 §4.5): via a `.deleting` rename, with its instance record and lock; refused for
// a live folder or a bench that answers; a record with no home dir is removed.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deleteHome } from "./hub-actions";
import { forgetSizes, projectEntry, projectKeys } from "./projects";
import { testHome } from "./test-homes";

test("deletes a gone home, its record and its lock", async () => {
	forgetSizes();
	const home = testHome();
	const gone = home.project("gamma", { gone: true });
	const lock = join(home.benchHome, "instances", `${gone.key}.lock`);
	writeFileSync(lock, "");
	const outcome = await deleteHome(home.benchHome, gone.key, {
		answers: async () => false,
	});
	expect(outcome).toMatchObject({ key: gone.key });
	expect("bytesFreed" in outcome && outcome.bytesFreed).toBeGreaterThan(0);
	expect(existsSync(join(home.benchHome, "projects", gone.key))).toBe(false);
	expect(
		existsSync(join(home.benchHome, "projects", `${gone.key}.deleting`)),
	).toBe(false);
	expect(
		existsSync(join(home.benchHome, "instances", `${gone.key}.json`)),
	).toBe(false);
	expect(existsSync(lock)).toBe(false);
});

test("refuses a live folder and a bench that answers; removes a record with no home dir", async () => {
	forgetSizes();
	const home = testHome();
	const live = home.project("alpha");
	expect(
		await deleteHome(home.benchHome, live.key, { answers: async () => false }),
	).toMatchObject({ error: expect.stringContaining("its folder exists") });
	const answering = home.project("beta", { pid: 111, gone: true });
	expect(
		await deleteHome(home.benchHome, answering.key, {
			answers: async () => true,
		}),
	).toMatchObject({
		error: expect.stringContaining("its bench is still running"),
	});
	home.recordOnly("1111111111111111", join(home.userHome, "nowhere"));
	expect(
		await deleteHome(home.benchHome, "1111111111111111", {
			answers: async () => false,
		}),
	).toEqual({ key: "1111111111111111", bytesFreed: 0 });
	expect(
		existsSync(join(home.benchHome, "instances", "1111111111111111.json")),
	).toBe(false);
});

test("a held home is an error row, nothing removed", async () => {
	forgetSizes();
	const home = testHome();
	const gone = home.project("gamma", { gone: true });
	// a home that cannot be renamed: a non-empty `.deleting` folder is already in the way
	const inTheWay = join(home.benchHome, "projects", `${gone.key}.deleting`);
	mkdirSync(inTheWay);
	writeFileSync(join(inTheWay, "x"), "x");
	const outcome = await deleteHome(home.benchHome, gone.key, {
		answers: async () => false,
	});
	expect(outcome).toMatchObject({ error: expect.stringContaining("held") });
	expect(existsSync(join(home.benchHome, "projects", gone.key))).toBe(true);
});

test("a project whose folder only a removed worktree had is not gone while its repository is there", async () => {
	forgetSizes();
	const home = testHome();
	const { key, record } = home.project("delta", { gone: true });
	const path = join(home.benchHome, "instances", `${key}.json`);
	writeFileSync(path, JSON.stringify({ ...record, repository: home.userHome }));
	const answers = { answers: async () => false };
	expect((await projectEntry(home.benchHome, key, answers)).folderGone).toBe(
		false,
	);
	expect(await deleteHome(home.benchHome, key, answers)).toHaveProperty(
		"error",
	);
	// a checkout's capture folder alone is no project of the index
	mkdirSync(join(home.benchHome, "projects", "2222222222222222", "capture"), {
		recursive: true,
	});
	expect(projectKeys(home.benchHome)).toEqual([key]);
});
