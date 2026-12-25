// The files a version is served with, over several checkouts: the caller's alone, never another's, the shared original given the
// caller's by content; the folder a version was committed in given nothing.
import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { versionHook } from "../capture/version-hook";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { git, scratchRepository } from "../lib/git-fixture";
import { Records } from "../records";
import { type VersionRefused, Versions, type VersionsAt } from ".";
import { STAND_IN_HOOK } from "./fixtures/stand-in-hook";

useScratchBenchHome();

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
		replayedIn: join(records.project.recordsFolder, "versions", "replayed"),
	};
}

/** The worktree as `v1`: other code than the original's, committed. */
function asVersion(at: VersionsAt, worktree: string): void {
	writeFileSync(join(worktree, "changed.txt"), "other code\n");
	git(worktree, "add", "changed.txt");
	git(worktree, "commit", "-qm", "changed");
	Versions.ofCommit(at, Versions.committedIn(worktree));
}

const serve = (at: VersionsAt) =>
	Versions.serve(at, "original", { hook: STAND_IN_HOOK, readyLimitS: 30 });

test("a declared file only another checkout holds is never taken: refused, nothing copied, with what is missing and the fix", async () => {
	const { main, one, two, give, at, original } = project();
	give(main, "main");
	give(one, "one");
	give(two, "two", false);
	const refused = (await serve(at(two)).catch(
		(error: VersionRefused) => error,
	)) as VersionRefused;
	expect(refused.message).toBe(
		`versions.copy: this checkout lacks ${CASES}; files are never taken from another checkout`,
	);
	expect(refused.next).toEqual([
		`put ${CASES} in ${two}, or take it out of versions.copy in gbench.json`,
	]);
	expect(refused.message).not.toContain(one);
	expect(refused.message).not.toContain(main);
	expect(existsSync(join(original().worktree, ENV))).toBe(false);
	expect(existsSync(join(original().worktree, CASES))).toBe(false);
}, 60_000);

test("a declared file this checkout holds is copied from it, nothing said, whatever the others hold", async () => {
	const { main, two, give, at, envOf } = project();
	give(main, "main");
	give(two, "two");
	const ofTwo = at(two);
	await serve(ofTwo);
	expect(envOf()).toBe("MARK=two");
	expect(ofTwo.notes).toEqual([]);
}, 60_000);

test("a .env left unrecorded in the bench's worktree is replaced, and gone at the stop", async () => {
	const { one, two, give, at, original, envOf } = project();
	give(one, "one");
	give(two, "two");
	const ofOne = at(one);
	await serve(ofOne);
	await Versions.stop(ofOne, "original");
	writeFileSync(join(original().worktree, ENV), "MARK=two\n");
	await serve(ofOne);
	expect(envOf()).toBe("MARK=one");
	expect(original().copied).toEqual([ENV, CASES]);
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

test("a version is given the caller's files too, never its own folder's, and that folder nothing", async () => {
	const { one, two, give, at, envOf, replayedIn } = project();
	give(one, "one");
	give(two, "two", false);
	asVersion(at(one), two);
	const ofOne = at(one);
	// each case is checked on each version, in turn
	for (const name of ["original", "v1", "original", "v1"])
		await Versions.serve(ofOne, name, { hook: STAND_IN_HOOK, readyLimitS: 30 });
	expect(envOf()).toBe("MARK=one");
	expect(readFileSync(join(replayedIn, ENV), "utf8")).toBe("MARK=one\n");
	expect(existsSync(join(replayedIn, CASES, "one.json"))).toBe(true);
	expect(ofOne.notes).toEqual([]);
	expect(readFileSync(join(two, ENV), "utf8")).toBe("MARK=two\n");
	expect(existsSync(join(two, CASES))).toBe(false);
	await Versions.stop(ofOne, "all");
	expect(existsSync(join(replayedIn, ENV))).toBe(false);
}, 60_000);

test("a file the version's commit holds is left as committed, and it is said when it differs from the caller's", async () => {
	const { one, worktree, give, at, replayedIn } = project();
	give(one, "one");
	const v1 = worktree("v1");
	writeFileSync(join(v1, ENV), "MARK=v2-own\n");
	git(v1, "add", "--force", ENV);
	const ofOne = at(one);
	asVersion(ofOne, v1);
	await Versions.serve(ofOne, "v1", { hook: STAND_IN_HOOK, readyLimitS: 30 });
	expect(readFileSync(join(replayedIn, ENV), "utf8")).toBe("MARK=v2-own\n");
	expect(ofOne.notes).toEqual([
		`v1 is served with the ${ENV} its commit holds, not this checkout's`,
	]);
	await Versions.stop(ofOne, "v1");
	expect(readFileSync(join(replayedIn, ENV), "utf8")).toBe("MARK=v2-own\n");
}, 60_000);

test("git-ignored files are cleared at each switch to another commit, and the caller's put back each time", async () => {
	const { one, worktree, give, at, replayedIn } = project();
	give(one, "one");
	const work = worktree("work");
	const ofOne = at(one);
	asVersion(ofOne, work);
	writeFileSync(join(work, "changed.txt"), "other code again\n");
	git(work, "commit", "-qam", "again");
	Versions.ofCommit(ofOne, Versions.committedIn(work));
	for (const name of ["v1", "v2", "v1"]) {
		await Versions.serve(ofOne, name, { hook: STAND_IN_HOOK, readyLimitS: 30 });
		expect(readFileSync(join(replayedIn, ENV), "utf8")).toBe("MARK=one\n");
		expect(existsSync(join(replayedIn, CASES, "one.json"))).toBe(true);
		// left there by a run, ignored as they are
		writeFileSync(join(replayedIn, CASES, "left.json"), "{}");
	}
	await Versions.serve(ofOne, "v2", { hook: STAND_IN_HOOK, readyLimitS: 30 });
	expect(existsSync(join(replayedIn, CASES, "left.json"))).toBe(false);
	await Versions.stop(ofOne, "all");
}, 60_000);

test("SH-1: gbench.json's copy, typed in a checkout's work folder: from that checkout, its files and no other's", async () => {
	const { one, two, worktree, give, at, original } = project();
	give(one, "one");
	give(two, "two");
	const work = worktree("work");
	Versions.workFolders.propose(at(one).records, work, one);
	const ofWork = at(work);
	const typedThere = await serve(ofWork);
	expect(readFileSync(join(original().worktree, ENV), "utf8")).toBe(
		"MARK=one\n",
	);
	expect(existsSync(join(original().worktree, CASES, "one.json"))).toBe(true);
	expect(ofWork.notes).toEqual([]);
	expect((await serve(at(one))).pid).toBe(typedThere.pid);
	// tried by another checkout since: that one's
	Versions.workFolders.keepTriedFrom(at(two).records, work, two);
	await serve(at(work));
	expect(readFileSync(join(original().worktree, ENV), "utf8")).toBe(
		"MARK=two\n",
	);
}, 60_000);

test("a folder is a checkout's own while it is the one proposed to it or last tried from, no other", () => {
	const { one, two, worktree, at } = project();
	const { records } = at(one);
	const { ownerOf, propose, keepTriedFrom } = Versions.workFolders;
	const [proposed, first, second] = [
		worktree("proposed"),
		worktree("first"),
		worktree("second"),
	];
	expect(ownerOf(records, proposed)).toBe(proposed);
	propose(records, proposed, one);
	keepTriedFrom(records, first, one);
	keepTriedFrom(records, second, one);
	expect(ownerOf(records, proposed)).toBe(one);
	expect(ownerOf(records, second)).toBe(one);
	expect(ownerOf(records, first)).toBe(first);
	expect(ownerOf(records, two)).toBe(two);
	expect(ownerOf(records, one)).toBe(one);
	// the checkout gone, the folder speaks for itself
	git(two, "worktree", "remove", "--force", one);
	expect(ownerOf(records, second)).toBe(second);
});

/** T40, the client's shape: the server in packages/graph-server naming its .env, gbench.json and the untracked .env only
 * in a worktree, the records an earlier worktree's; the .env's loader in apps/api/dev, named from the server's folder
 * (T44), marking that it ran; the server started from the copy's root, through `before` first. */
function serverInWorktree(before = "") {
	const { scratch, main, worktree } = scratchRepository();
	const server = join(main, "packages", "graph-server");
	mkdirSync(server, { recursive: true });
	writeFileSync(
		join(server, "langgraph.json"),
		JSON.stringify({ graphs: { a: "./graph.ts:a" }, env: ".env" }),
	);
	mkdirSync(join(main, "apps", "api", "dev"), { recursive: true });
	writeFileSync(
		join(main, LOADER),
		'import { writeFileSync } from "node:fs";\nwriteFileSync(process.env.GBENCH_CAPTURE_DIR + "/loader-ran", "");\n',
	);
	writeFileSync(join(main, ".gitignore"), ".env\n");
	git(main, "add", ".");
	git(main, "commit", "-qm", "server");
	const earlier = worktree("earlier");
	const work = worktree("work");
	writeFileSync(
		join(work, "gbench.json"),
		JSON.stringify({
			versions: {
				serve: `${before}"${bun}" "${fixtures}/fake-agent-server.ts" {port}`,
				copy: [SERVER_ENV],
			},
		}),
	);
	writeFileSync(
		join(work, SERVER_ENV),
		"NODE_OPTIONS=--import=../../apps/api/dev/text-import.mjs\n",
	);
	const records = Records.open(earlier, {
		home: join(scratch, "home"),
		clock: () => new Date(),
	});
	stops.push(async () => {
		await Versions.stop({ records, folder: work }, "all");
		records.close();
	});
	const at: VersionsAt = { records: Records.at(records, work), folder: work };
	return { work, at };
}
const SERVER_ENV = "packages/graph-server/.env";
const LOADER = "apps/api/dev/text-import.mjs";
/** Served with the real hook: its loaders are found as a version server's are. */
const serveHooked = (at: VersionsAt) =>
	Versions.serve(at, "original", { hook: versionHook(), readyLimitS: 60 });
const startedWithOf = (at: VersionsAt) =>
	JSON.parse(
		readFileSync(
			join(
				Versions.captureFolderOf(at.records, "original"),
				"started-with.json",
			),
			"utf8",
		),
	);

test("T40: the original is served with its copied .env's NODE_OPTIONS, its copy's langgraph.json read once its commit is there", async () => {
	const { at } = serverInWorktree();
	await Versions.pinOriginal(at, "main");
	await serveHooked(at);
	const original = Versions.named(at, "original");
	expect(original.copied).toEqual([SERVER_ENV]);
	expect(startedWithOf(at).NODE_OPTIONS).toStartWith(
		`--import "${pathToFileURL(join(original.worktree, LOADER)).href}" --import `,
	);
}, 90_000);

test("T44: the .env's relative loader is found from its langgraph.json folder, so a node process at the copy's root (as pnpm starts one) loads it", async () => {
	// node itself, not pnpm: pnpm 12 is a single executable that reads no NODE_OPTIONS, only the node it starts does
	const { at } = serverInWorktree('node -e "" && ');
	await Versions.pinOriginal(at, "main");
	await serveHooked(at);
	const captureFolder = Versions.captureFolderOf(at.records, "original");
	expect(existsSync(join(captureFolder, "loader-ran"))).toBe(true);
}, 90_000);

test("T44: a loader the .env names that is not there refuses before any server starts, naming it, the file and the folder", async () => {
	const { work, at } = serverInWorktree();
	writeFileSync(join(work, SERVER_ENV), "NODE_OPTIONS=--import=./gone.mjs\n");
	await Versions.pinOriginal(at, "main");
	const refused = (await serveHooked(at).catch(
		(error: VersionRefused) => error,
	)) as VersionRefused;
	const served = join(
		Versions.named(at, "original").worktree,
		"packages",
		"graph-server",
	);
	expect(refused.message).toBe(
		`original not ready: NODE_OPTIONS in ${join(served, ".env")}: --import ./gone.mjs not found from ${served}`,
	);
	expect(refused.next).toEqual([]);
	expect(Versions.named(at, "original").pid).toBeUndefined();
}, 60_000);

test("T40: a versions.copy file the copy lacks after the copy step refuses the version, naming the file and its source, no server started", async () => {
	const { work, at } = serverInWorktree();
	await Versions.pinOriginal(at, "main");
	at.source = { from: work, paths: [] };
	const refused = (await serve(at).catch(
		(error: VersionRefused) => error,
	)) as VersionRefused;
	expect(refused.message).toBe(
		`original not ready: ${SERVER_ENV} (versions.copy) not found in ${work}`,
	);
	expect(Versions.named(at, "original").pid).toBeUndefined();
}, 60_000);
