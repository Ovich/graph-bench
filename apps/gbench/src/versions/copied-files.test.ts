// The files a version is served with, over several checkouts: one checkout's whole, the shared original given the
// caller's by content, never under another's replay; what was replaced said by name.
import { afterAll, expect, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { git, scratchRepository } from "../lib/git-fixture";
import { Records } from "../records";
import { type VersionRefused, Versions, type VersionsAt } from ".";

const fixtures = join(import.meta.dir, "fixtures").replaceAll("\\", "/");
const bun = process.execPath.replaceAll("\\", "/");
const stops: (() => Promise<unknown>)[] = [];
afterAll(async () => {
	for (const stop of stops) await stop();
}, 60_000);

const CASES = "packages/graph/cases/";
const ENV = "packages/graph/.env";

/** gbench.json at the root, the graph's files in a subfolder; `one` and `two` each with their own .env and cases. */
function project() {
	const { scratch, main, worktree } = scratchRepository();
	writeFileSync(
		join(main, "gbench.json"),
		JSON.stringify({
			versions: {
				serve: `"${bun}" "${fixtures}/fake-agent-server.ts" {port}`,
				copy: [ENV, CASES],
			},
		}),
	);
	writeFileSync(join(main, ".gitignore"), ".env\ncases/\n");
	git(main, "add", ".");
	git(main, "commit", "-qm", "config");
	const records = Records.open(main, {
		home: join(scratch, "home"),
		clock: () => new Date(),
	});
	const give = (folder: string, mark: string, cases = true) => {
		writeFileSync(join(folder, ENV), `MARK=${mark}\n`);
		if (!cases) return;
		mkdirSync(join(folder, CASES), { recursive: true });
		writeFileSync(join(folder, CASES, `${mark}.json`), "{}");
	};
	const [one, two] = [worktree("one"), worktree("two")];
	const at = (folder: string): VersionsAt & { notes: string[] } => ({
		records: Records.at(records, folder),
		folder,
		notes: [],
	});
	stops.push(async () => {
		await Versions.stop({ records, folder: main }, "all");
		records.close();
	});
	const original = () => Versions.named(at(one), "original");
	return {
		main,
		one,
		two,
		worktree,
		records,
		give,
		at,
		original,
		envOf: () => readFileSync(join(original().worktree, ENV), "utf8").trim(),
	};
}

/** The worktree as `v2`: other code than the original's, committed. */
async function asVersion(at: VersionsAt, worktree: string): Promise<void> {
	writeFileSync(join(worktree, "changed.txt"), "other code\n");
	git(worktree, "add", "changed.txt");
	git(worktree, "commit", "-qm", "changed");
	await Versions.ofWorktree(at, worktree);
}

const serve = (at: VersionsAt, holds = false) =>
	Versions.serve(at, "original", { readyLimitS: 30, holds });

test("a checkout that lacks a file leaves nothing of its own behind: every path from one that holds them all, which is named", async () => {
	const { one, two, give, at, envOf } = project();
	give(one, "one");
	give(two, "two", false);
	const ofTwo = at(two);
	await serve(ofTwo);
	expect(envOf()).toBe("MARK=one");
	expect(ofTwo.notes).toEqual([
		`files copied from ${one}: this checkout lacks ${CASES}`,
	]);
}, 60_000);

test("the main checkout comes before another one; none that holds them all is refused, nothing copied, each named with what it lacks", async () => {
	const { main, one, two, give, at, original, envOf } = project();
	give(two, "two", false);
	const refused = (await serve(at(two)).catch(
		(error: VersionRefused) => error,
	)) as VersionRefused;
	expect(refused.message).toContain("no checkout holds every path it names");
	expect(refused.message).toContain(
		`this one lacks ${CASES}, ${main} lacks ${ENV}, ${CASES}, and 1 more looked in`,
	);
	expect(refused.message).not.toContain(one);
	expect(existsSync(join(original().worktree, ENV))).toBe(false);
	give(one, "one");
	give(main, "main");
	await serve(at(two));
	expect(envOf()).toBe("MARK=main");
}, 60_000);

test("a .env left unrecorded in the made original is gbench's: replaced, recorded, named without its contents", async () => {
	const { one, two, give, at, original, envOf, records } = project();
	give(one, "one");
	give(two, "two");
	// as the build before left it: B's file in the worktree, on no record
	writeFileSync(join(original().worktree, ENV), "MARK=two\n");
	expect(records.versions.get("original")?.copied).toEqual([]);
	const ofOne = at(one);
	await serve(ofOne);
	expect(envOf()).toBe("MARK=one");
	expect(original().copied).toEqual([ENV, CASES]);
	expect(ofOne.notes).toEqual([
		`original's ${ENV} was not this checkout's: replaced`,
	]);
	await Versions.stop(ofOne, "original");
	expect(existsSync(join(original().worktree, ENV))).toBe(false);
}, 60_000);

test("the shared original follows the caller's files, a whole folder at a time, its server started again; the same files reuse it", async () => {
	const { one, two, give, at, original, envOf } = project();
	give(one, "one");
	give(two, "two");
	const first = await serve(at(one));
	expect((await serve(at(one))).reused).toBe(true);
	const second = await serve(at(two));
	expect(second.reused).toBe(false);
	expect(second.pid).not.toBe(first.pid);
	expect(envOf()).toBe("MARK=two");
	const cases = join(original().worktree, CASES);
	expect(existsSync(join(cases, "two.json"))).toBe(true);
	expect(existsSync(join(cases, "one.json"))).toBe(false);
}, 60_000);

test("never under another checkout's replay: the caller waits, its own replays go on, then the files change", async () => {
	const { one, two, give, at, envOf } = project();
	give(one, "one");
	give(two, "two");
	const replaying = await serve(at(one), true);
	let isServed = false;
	const waiting = serve(at(two)).then((served) => {
		isServed = true;
		return served;
	});
	await Bun.sleep(1_500);
	expect(isServed).toBe(false);
	expect(envOf()).toBe("MARK=one");
	const again = await serve(at(one), true);
	expect(again.reused).toBe(true);
	replaying.release();
	replaying.release();
	await Bun.sleep(600);
	expect(isServed).toBe(false);
	again.release();
	expect((await waiting).reused).toBe(false);
	expect(envOf()).toBe("MARK=two");
}, 60_000);

test("a replay that outlasts the wait is named, nothing of it cut", async () => {
	const { one, two, give, at, envOf } = project();
	give(one, "one");
	give(two, "two");
	const replaying = await serve(at(one), true);
	const refused = (await serve(at(two)).catch(
		(error: VersionRefused) => error,
	)) as VersionRefused;
	expect(refused.message).toContain(`${one} is replaying on it`);
	expect(envOf()).toBe("MARK=one");
	expect((await fetch(`${replaying.url}/ok`)).ok).toBe(true);
	replaying.release();
}, 90_000);

test("a caller that is a version's own worktree: what gbench put in it is not its own, and one command takes one checkout's files (N1)", async () => {
	const { one, two, give, at, envOf, original } = project();
	give(one, "one");
	give(two, "two", false);
	for (const round of [1, 2]) {
		const ofTwo = at(two);
		if (round === 1) await asVersion(ofTwo, two);
		// a round checks each case on each version, in turn
		for (const name of ["original", "v2", "original", "v2"])
			await Versions.serve(ofTwo, name, { readyLimitS: 30 });
		expect(envOf()).toBe("MARK=one");
		expect(existsSync(join(original().worktree, CASES, "one.json"))).toBe(true);
		expect(ofTwo.notes).toEqual([
			`files copied from ${one}: this checkout lacks ${CASES}`,
			`v2 is served with its own ${ENV}, not the one other versions are given`,
		]);
	}
	await Versions.stop(at(two), "v2");
	expect(readFileSync(join(two, ENV), "utf8")).toBe("MARK=two\n");
	expect(existsSync(join(two, CASES))).toBe(false);
}, 60_000);

test("a version's worktree keeps its own .env, and it is said when it differs from the one the others are given", async () => {
	const { one, worktree, give, at } = project();
	give(one, "one");
	const v2 = worktree("v2");
	writeFileSync(join(v2, ENV), "MARK=v2-own\n");
	const ofOne = at(one);
	await asVersion(ofOne, v2);
	await Versions.serve(ofOne, "v2", { readyLimitS: 30 });
	expect(ofOne.notes).toEqual([
		`v2 is served with its own ${ENV}, not the one other versions are given`,
	]);
	expect(ofOne.notes.join()).not.toContain("v2-own");
	await Versions.stop(ofOne, "v2");
	expect(readFileSync(join(v2, ENV), "utf8")).toBe("MARK=v2-own\n");
	// given one's files, it is no source of its own for a checkout that has none
	rmSync(join(v2, ENV));
	await Versions.serve(at(one), "v2", { readyLimitS: 30 });
	const third = worktree("third");
	rmSync(join(one, CASES), { recursive: true });
	const refused = await serve(at(third)).catch(
		(error: VersionRefused) => error,
	);
	expect((refused as VersionRefused).message).not.toContain(v2);
	await Versions.stop(ofOne, "v2");
	give(one, "one");
	// the same content is no difference
	writeFileSync(join(v2, ENV), "MARK=one\n");
	const again = at(one);
	await Versions.serve(again, "v2", { readyLimitS: 30 });
	expect(again.notes).toEqual([]);
}, 60_000);
