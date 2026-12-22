// The index's listing (index slice #1242 §4.1, §9): every home, running, stopped, gone, newer, a record with no home;
// the bench home's size; no git; a dead bench's stale running row is not running.

import { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import {
	existsSync,
	mkdirSync,
	renameSync,
	rmSync,
	utimesSync,
	writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { folderHash } from "../lib/folder-hash";
import { folderSize } from "../lib/folder-size";
import { scratchRepository } from "../lib/git-fixture";
import { checkoutOf } from "../lib/repository";
import { sizeWords } from "../lib/size-words";
import { Project } from "../project";
import { Records } from "../records";
import { Hub } from ".";
import { deleteHome } from "./hub-actions";
import { hubUrlOf } from "./hub-record";
import {
	byProjectName,
	forgetSizes,
	listProjects,
	projectsFolder,
} from "./projects";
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

/** The projects of a scratch repository `app`, each as its instance leaves it; `named` lists them by folder. */
function repositoryProjects() {
	forgetSizes();
	const { scratch, main, worktree } = scratchRepository();
	const benchHome = join(scratch, "home", ".graph-bench");
	mkdirSync(join(benchHome, "instances"), { recursive: true });
	return {
		scratch,
		main,
		worktree,
		/** Opened from `checkout`: its records made, its instance recorded; the name its own page says. */
		started(folder: string, checkout = folder): string {
			const records = Records.open(folder, {
				home: join(scratch, "home"),
				clock: () => new Date("2026-12-01T00:00:00Z"),
			});
			const { name, recordsFolder } = Records.at(records, checkout).project;
			records.close();
			writeFileSync(
				join(benchHome, "instances", `${basename(recordsFolder)}.json`),
				JSON.stringify({
					folder,
					repository: checkoutOf(checkout)?.main,
					port: 1,
					secret: "s",
					pid: null,
				}),
			);
			return name;
		},
		named: async () => {
			const { projects } = await listProjects(benchHome, {
				answers: async () => false,
			});
			return projects
				.map(({ folder, name, within }) => [folder, name, within])
				.sort();
		},
	};
}

test("a project first opened from a worktree has its repository's name, on its own page and in the list, the worktree gone too", async () => {
	const { main, worktree, started, named } = repositoryProjects();
	const draft = worktree("draft-fixtures");
	expect(started(draft)).toBe("app");
	expect(await named()).toEqual([[draft, "app", undefined]]);
	rmSync(draft, { recursive: true, force: true });
	expect(await named()).toEqual([[draft, "app", undefined]]);
	expect(started(draft, main)).toBe("app");
});

test("two projects of one repository: its name for both, the folder inside it beside the one below; alone, the name alone", async () => {
	const { main, started, named } = repositoryProjects();
	const graph = join(main, "packages", "graph");
	expect(started(graph)).toBe("app");
	expect(await named()).toEqual([[graph, "app", undefined]]);
	expect(started(main)).toBe("app");
	expect(await named()).toEqual([
		[main, "app", undefined],
		[graph, "app", "packages/graph"],
	]);
});

test("the same name and the same place in it: each with its whole folder", async () => {
	const { main, worktree, started, named } = repositoryProjects();
	const draft = worktree("draft-fixtures");
	started(main);
	started(draft);
	expect(await named()).toEqual([
		[main, "app", main],
		[draft, "app", draft],
	]);
});

test("a project whose repository is gone keeps its name; one with no repository has its folder's, gone or not", async () => {
	const { scratch, main, started, named } = repositoryProjects();
	const plain = join(scratch, "plain");
	mkdirSync(plain);
	expect(started(plain)).toBe("plain");
	started(join(main, "packages", "graph"));
	renameSync(main, join(scratch, "moved"));
	rmSync(plain, { recursive: true });
	expect(await named()).toEqual([
		[join(main, "packages", "graph"), "app", undefined],
		[plain, "plain", undefined],
	]);
});

test("a known size is given at once and read again behind it; only a home never read is waited for", async () => {
	forgetSizes();
	const home = testHome();
	const { key } = home.project("eta", { pid: null });
	mkdirSync(join(projectsFolder(home.benchHome), key, "capture"), {
		recursive: true,
	});
	let now = 0;
	let bytes = 1_000;
	let walks = 0;
	const walked = Promise.withResolvers<void>();
	const deps = {
		answers: async () => false,
		clock: () => now,
		// the home's capture folder is the one walked here; the rest measures nothing
		sizeOf: async (dir: string) => {
			if (basename(dir) !== "capture") return 0;
			walks++;
			if (walks > 1) await walked.promise;
			return bytes;
		},
	};
	const first = await listProjects(home.benchHome, deps);
	expect(first.projects[0]?.split?.captures).toBe(1_000);
	now += 31_000;
	bytes = 2_000;
	// the walk behind it holds on: the listing answers with the size it knew
	const stale = await listProjects(home.benchHome, deps);
	expect(stale.projects[0]?.split?.captures).toBe(1_000);
	expect(stale.projects[0]?.bytes).toBe(first.projects[0]?.bytes);
	walked.resolve();
	// the walk behind ends: the home's entries read and summed after the held folder
	await Bun.sleep(50);
	const read = (await listProjects(home.benchHome, deps)).projects[0];
	expect(read?.split?.captures).toBe(2_000);
	expect(read?.bytes).toBe((first.projects[0]?.bytes ?? 0) + 1_000);
});

test("T26: each project names its repository, the index's one row for all its checkouts and folders", async () => {
	forgetSizes();
	const home = testHome();
	const alone = home.project("alone", { pid: null, port: 47_203 });
	const listing = await listProjects(home.benchHome, {
		answers: async () => false,
	});
	const byKey = Object.fromEntries(listing.projects.map((p) => [p.key, p]));
	expect(byKey[alone.key]?.repository).toBe(byKey[alone.key]?.folder ?? "");
});

test("T59a: each project's size split by what grows it, measured file by file: the parts sum to its size on disk", async () => {
	forgetSizes();
	const home = testHome();
	const { key } = home.project("theta", { pid: null });
	const projectHome = join(projectsFolder(home.benchHome), key);
	const put = (path: string, bytes: number) => {
		mkdirSync(join(projectHome, path, ".."), { recursive: true });
		writeFileSync(join(projectHome, path), "x".repeat(bytes));
	};
	put("capture/12.jsonl", 100);
	put("versions/replayed/index.js", 196);
	put("versions/replayed/.git", 4);
	put("checkout-copies/app-1234.sqlite", 300);
	put("records-schema9.sqlite", 50);
	const madeAt = (path: string, iso: string) =>
		utimesSync(join(projectHome, path), new Date(iso), new Date(iso));
	madeAt("versions/replayed", "2026-12-20T12:00:00Z");
	madeAt("checkout-copies/app-1234.sqlite", "2026-12-01T12:00:00Z");
	madeAt("records-schema9.sqlite", "2026-12-10T12:00:00Z");
	put("labs/lab-1/request.json", 70);
	put("store-seeds/exp%3A1.json", 5);
	const [theta] = (
		await listProjects(home.benchHome, { answers: async () => false })
	).projects;
	const records = theta?.split?.records ?? 0;
	expect(records).toBeGreaterThan(0);
	expect(theta?.split).toEqual({
		records,
		captures: 100,
		versions: 200,
		copies: 350,
		other: 75,
	});
	expect(theta?.bytes).toBe(folderSize(projectHome));
	expect(
		projectsText({
			home: home.benchHome,
			totalBytes: 0,
			projects: theta ? [theta] : [],
		}),
	).toContain(
		`(records ${sizeWords(records)}; captures 100 B; versions 200 B: 1 worktree, 1 goes after 14 days unused, from 2027-01-03; copies 350 B: gather copies kept until 2026-12-31, upgrade copies kept until 2027-03-10; other 75 B)`,
	);
	// T63: the same in --json
	expect(theta?.goes).toEqual({
		worktrees: 1,
		unneeded: 1,
		unusedDays: 14,
		firstAt: "2027-01-03T12:00:00.000Z",
		copiesUntil: {
			gather: "2026-12-31T12:00:00.000Z",
			upgrade: "2027-03-10T12:00:00.000Z",
		},
	});
});

test("T63: a home whose folder is gone but holds data stays listed, with where to delete it", async () => {
	forgetSizes();
	const home = testHome();
	home.project("gamma", {
		pid: null,
		gone: true,
		runs: [{ graph: "agent", run: "r1", startedAt: "2026-12-01T00:01:00Z" }],
	});
	const listing = await listProjects(home.benchHome, {
		answers: async () => false,
	});
	expect(projectsText(listing)).toContain("folder gone · 1 run");
	// V1-41: the CLI's own way, whatever index runs; a home holding records goes only on the person's words
	const [gamma] = listing.projects;
	expect(projectsText(listing)).toContain(
		`· forget it: gbench projects --forget ${gamma?.key}`,
	);
	const saved = process.env.GBENCH_HOME;
	process.env.GBENCH_HOME = home.benchHome;
	try {
		const key = gamma?.key ?? "";
		expect(await Hub.forgetHome(key, false)).toEqual({
			refused: `${key} holds records: forgetting its home deletes them, the person's to ask for`,
			next: [`gbench projects --forget ${key} --ok '<their words>'`],
		});
		expect(await Hub.forgetHome(key, true)).toMatchObject({
			text: expect.stringMatching(new RegExp(`^forgot ${key}: .+ freed$`)),
		});
	} finally {
		if (saved === undefined) delete process.env.GBENCH_HOME;
		else process.env.GBENCH_HOME = saved;
	}
});

test("T68b: a repository of several servers whose root gbench.json shared one home keeps it, named, told once to each new server's project, removable like any", async () => {
	forgetSizes();
	const { scratch, main } = scratchRepository();
	const benchHome = join(scratch, "home", ".graph-bench");
	const [graph, other] = ["graph", "other"].map((name) => {
		const server = join(main, "packages", name);
		mkdirSync(server, { recursive: true });
		writeFileSync(
			join(server, "langgraph.json"),
			JSON.stringify({ graphs: { [name]: "./src/graph.ts:graph" } }),
		);
		return server;
	}) as [string, string];
	writeFileSync(join(main, "gbench.json"), '{ "dataVersion": "1" }');
	// the home an earlier build shared for both servers, at the repository's root
	Records.open(main, {
		home: join(scratch, "home"),
		clock: () => new Date("2026-12-01T00:00:00Z"),
	}).close();
	const sharedKey = folderHash(main);
	const shared = join(projectsFolder(benchHome), sharedKey);
	mkdirSync(join(benchHome, "instances"), { recursive: true });
	writeFileSync(
		join(benchHome, "instances", `${sharedKey}.json`),
		JSON.stringify({ folder: main, port: 47_862, secret: "s", pid: null }),
	);
	const home = join(scratch, "home");
	const tell = (server: string) =>
		Records.tellSharedRootHome(
			server,
			{ home },
			Project.sharedRootOf(server) as string,
			hubUrlOf(47_861),
		);
	try {
		const listing = await listProjects(benchHome, {
			answers: async () => false,
		});
		expect(listing.projects.map(({ key, name }) => [key, name])).toEqual([
			[sharedKey, "earlier shared records of app (before projects per server)"],
		]);
		const said = (server: string) =>
			Records.takeSaidOnce(join(projectsFolder(benchHome), folderHash(server)));
		for (const server of [graph, other]) {
			// at its bench's first start, before its records are made; its first reader, CLI or page, takes it
			tell(server);
			Records.open(server, { home, clock: () => new Date() }).close();
			expect(said(server)).toBe(
				`earlier records of this repository are in ${shared}: open http://localhost:47861/open/${sharedKey}`,
			);
			tell(server);
			expect(said(server)).toBeUndefined();
		}
		// T121: no index of this home running, the line names the records alone, never another home's link
		const third = join(main, "packages", "third");
		mkdirSync(third, { recursive: true });
		writeFileSync(
			join(third, "langgraph.json"),
			JSON.stringify({ graphs: { third: "./src/graph.ts:graph" } }),
		);
		Records.tellSharedRootHome(
			third,
			{ home },
			Project.sharedRootOf(third) as string,
			undefined,
		);
		Records.open(third, { home, clock: () => new Date() }).close();
		expect(said(third)).toBe(
			`earlier records of this repository are in ${shared}`,
		);
		// the root's own project is told nothing, and its home is kept as it is
		tell(main);
		expect(said(main)).toBeUndefined();
		expect(existsSync(join(shared, "records.sqlite"))).toBe(true);
		// removable like any home: once its folder is gone
		rmSync(main, { recursive: true, force: true });
		expect(
			await deleteHome(benchHome, sharedKey, { answers: async () => false }),
		).toMatchObject({ key: sharedKey });
		expect(existsSync(shared)).toBe(false);
	} finally {
		rmSync(scratch, { recursive: true, force: true });
	}
});
