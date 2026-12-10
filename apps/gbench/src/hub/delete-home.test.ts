// Deleting a dead home (index slice #1242 §4.5): via a `.deleting` rename, with its instance record and lock; refused for
// a live folder or a bench that answers; a record with no home dir is removed.
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deleteHome } from "./hub-actions";
import { forgetSizes } from "./projects";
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
