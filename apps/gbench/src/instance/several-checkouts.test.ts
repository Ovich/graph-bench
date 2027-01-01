// One instance for every checkout of a repository, each with its own server, runs and end: real
// instances over scratch worktrees, each with its own Agent Server in miniature.
import { Database } from "bun:sqlite";
import { afterAll, expect, test } from "bun:test";
import {
	cpSync,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { callLines, tagsOf } from "../calls/capture-fixture-files";
import { setDailyBudget } from "../cost/daily-budget";
import { FILE, listOf, recordConversations } from "../experiment/shop.fixture";
import { folderHash } from "../lib/folder-hash";
import { git, scratchRepository } from "../lib/git-fixture";
import { processIsAlive } from "../lib/process-alive";
import { Records } from "../records";
import { serveAgent } from "./fixtures/agent-server";

const entry = join(import.meta.dir, "..", "main.ts");
const ends: (() => void)[] = [];
afterAll(() => {
	for (const end of ends.reverse()) end();
});

function bench(home: string, build?: string) {
	const environment: Record<string, string | undefined> = {
		...process.env,
		HOME: home,
		USERPROFILE: home,
		GBENCH_HOME: join(home, "bench-home"),
		GBENCH_NO_HUB: "1",
		GBENCH_NO_DISCOVER: "1",
		...(build ? { GBENCH_BUILD: build } : {}),
	};
	const start = (folder: string, ...args: string[]) =>
		Bun.spawn(["bun", entry, ...args], {
			cwd: folder,
			windowsHide: true,
			env: environment,
			stdout: "pipe",
			stderr: "pipe",
		});
	const gbench = async (folder: string, ...args: string[]) => {
		const ran = start(folder, ...args);
		const [text, said] = await Promise.all([
			new Response(ran.stdout).text(),
			new Response(ran.stderr).text(),
		]);
		return { text, said, exit: await ran.exited };
	};
	/** The one instance record, or the one of the project `of` names. */
	const record = (of?: string) => {
		const folder = join(home, "bench-home", "instances");
		if (!existsSync(folder)) return { pid: null };
		const [name] = of
			? [`${folderHash(of)}.json`]
			: readdirSync(folder).filter((each) => each.endsWith(".json"));
		return JSON.parse(readFileSync(join(folder, name as string), "utf8"));
	};
	ends.push(() => {
		const { pid } = record();
		if (pid && processIsAlive(pid)) process.kill(pid);
	});
	return { gbench, start, record };
}

function checkouts(...names: string[]) {
	const { scratch, main, worktree } = scratchRepository();
	const folders = names.map(worktree);
	const servers = names.map(() => {
		const server = serveAgent("agent");
		ends.push(server.stop);
		return server;
	});
	return { scratch, main, folders, servers };
}

/** What a page open on the bench reads, once it is told of `servers` of them: the bench says them anew as one opens. */
async function pageRead<State extends { servers: object[] }>(
	port: number,
	servers: number,
): Promise<State> {
	const left = new AbortController();
	try {
		await fetch(`http://127.0.0.1:${port}/api/live`, { signal: left.signal });
		for (let tries = 0; tries < 100; tries++) {
			const read = await fetch(`http://127.0.0.1:${port}/api/state`);
			const state = (await read.json()) as State;
			if (state.servers.length === servers) return state;
			await Bun.sleep(100);
		}
		throw new Error(`not ${servers} servers within 10 s`);
	} finally {
		left.abort();
	}
}

const runGraph = (
	gbench: ReturnType<typeof bench>["gbench"],
	folder: string,
	...more: string[]
) =>
	gbench(
		folder,
		"run",
		"agent",
		"--input",
		"{}",
		// CLI decision 2: a first run with no cap set goes on the person's yes; the servers here are stand-ins
		"--ok",
		"a stand-in, nothing paid",
		...more,
	);

test("two checkouts with two servers, interleaved: attach, run, @last and --stop each one's own, runs kept for the project (T15b)", async () => {
	const { scratch, main, folders, servers } = checkouts("one", "two");
	const [one, two] = folders as [string, string];
	const [ofOne, ofTwo] = servers as [
		ReturnType<typeof serveAgent>,
		ReturnType<typeof serveAgent>,
	];
	const { gbench, record } = bench(scratch);

	const first = await gbench(one, "attach", ofOne.url);
	expect(first.exit).toBe(0);
	const { pid, port } = record();
	expect(record().folder).toBe(main);
	const second = await gbench(two, "attach", ofTwo.url);
	expect(second.exit).toBe(0);
	expect(second.text).toContain("agent");
	// one instance, both servers kept
	expect(record()).toMatchObject({ pid, port });

	expect((await gbench(two, "record")).text).toStartWith(
		"runs of app kept (all its checkouts)",
	);

	expect((await runGraph(gbench, one)).exit).toBe(0);
	expect((await runGraph(gbench, two)).exit).toBe(0);
	expect((await runGraph(gbench, two)).exit).toBe(0);
	expect([ofOne.runCount(), ofTwo.runCount()]).toEqual([1, 2]);

	// r1 is the first checkout's, r2 and r3 the second's
	expect((await gbench(one, "show", "agent/@last")).text).toContain("agent/r1");
	expect((await gbench(two, "show", "agent/@last")).text).toContain("agent/r3");
	// each run's branch and commit, now that they come from two checkouts
	const listed = (await gbench(one, "show", "agent")).text;
	expect(listed).toMatch(/r2 .* two@[0-9a-f]{7}/);
	expect(listed).toMatch(/agent\/r1 .* one@[0-9a-f]{7}/);
	// an absolute address is the project's
	expect((await gbench(one, "show", "agent/r3")).text).toContain("agent/r3");

	const state = () =>
		pageRead<{
			home?: string;
			runs: { name: string; code?: { at: string; checkout: string } }[];
			recording: unknown;
			servers: { url: string; checkout?: unknown }[];
		}>(port, 2);
	expect((await state()).recording).toMatchObject({ on: true });
	const graphRuns = (await (
		await fetch(`http://127.0.0.1:${port}/api/runs?graph=agent`)
	).json()) as { name: string; code?: { at: string } }[];
	expect(graphRuns.find((run) => run.name === "r2")?.code?.at).toMatch(/^two@/);
	expect((await state()).home).toBe(join(scratch, "bench-home"));
	expect((await state()).runs.find((run) => run.name === "r2")?.code).toEqual({
		at: expect.stringMatching(/^two@[0-9a-f]{7}$/),
		checkout: two,
	});
	// each server said whose it is
	expect(
		(await state()).servers.map(({ url, checkout }) => [url, checkout]),
	).toEqual(
		[
			[ofOne.url, { name: "one", folder: one }],
			[ofTwo.url, { name: "two", folder: two }],
		].sort(([a], [b]) => ((a as string) < (b as string) ? -1 : 1)),
	);
	expect((await state()).servers.map((server) => server.url).sort()).toEqual(
		[ofOne.url, ofTwo.url].sort(),
	);
	// a label held by the other checkout's run is refused by its name
	await runGraph(gbench, two, "--label", "try");
	expect((await runGraph(gbench, one, "--label", "try")).text).toContain(
		`label try is taken on this graph: its run is success, from ${two}`,
	);

	const left = await gbench(one, "--stop");
	expect(left.exit).toBe(0);
	expect(left.text).toContain(
		`ended here; the bench stays up for ${two} (server ${ofTwo.url})`,
	);
	expect(processIsAlive(pid)).toBe(true);
	// the second one still works; the first comes back to its own server with nothing to attach again
	expect((await runGraph(gbench, two)).exit).toBe(0);
	const sent = ofOne.runCount();
	expect((await runGraph(gbench, one)).exit).toBe(0);
	expect(ofOne.runCount()).toBe(sent + 1);

	await gbench(one, "--stop");
	// the project's runs go on being kept whichever checkout stopped
	for (const folder of [two, one])
		expect((await gbench(folder, "record")).text).toStartWith(
			"runs of app kept (all its checkouts)",
		);
	await gbench(one, "--stop");
	expect((await gbench(two, "--stop")).text).toStartWith("stopped");
	// one project, its capture folder inside it: no checkout's of its own
	const projects = join(scratch, "bench-home", "projects");
	expect(readdirSync(projects)).toEqual([folderHash(main)]);
	expect(processIsAlive(pid)).toBe(false);
}, 120_000);

test("two checkouts at once: each command in its own, and the open page names the one used last", async () => {
	const { scratch, folders, servers } = checkouts("one", "two");
	const [one, two] = folders as [string, string];
	const { gbench, record } = bench(scratch);
	const inBoth = (...args: string[]) =>
		Promise.all(folders.map((folder) => gbench(folder, ...args)));
	for (const [index, folder] of folders.entries())
		await gbench(folder, "attach", (servers[index] as { url: string }).url);
	const ran = await Promise.all([
		runGraph(gbench, one),
		runGraph(gbench, two),
		runGraph(gbench, one),
		runGraph(gbench, two),
	]);
	expect(ran.map(({ exit }) => exit)).toEqual([0, 0, 0, 0]);
	// each on its own server, and each one's last is its own
	expect(
		servers.map((server) => (server as { runCount(): number }).runCount()),
	).toEqual([2, 2]);
	const { runs } = await pageRead<{
		servers: object[];
		runs: { name: string; code: { checkout: string } }[];
	}>(record().port, 2);
	const newestOf = (folder: string) =>
		runs.find(({ code }) => code.checkout === folder)?.name;
	const [ofOne, ofTwo] = await inBoth("show", "agent/@last");
	expect(ofOne?.text).toContain(`agent/${newestOf(one)}`);
	expect(ofTwo?.text).toContain(`agent/${newestOf(two)}`);

	const left = new AbortController();
	ends.push(() => left.abort());
	const feed = await fetch(`http://127.0.0.1:${record().port}/api/live`, {
		signal: left.signal,
	});
	// read as it comes, as a page does: a feed nobody reads is let go
	void (async () => {
		for await (const _ of feed.body as ReadableStream<Uint8Array>);
	})().catch(() => undefined);
	const named = async () => {
		const read = await fetch(`http://127.0.0.1:${record().port}/api/state`);
		const { project, status } = (await read.json()) as {
			project: { folder: string; name: string };
			status: { servers: object };
		};
		return { ...project, servers: Object.keys(status.servers).sort() };
	};
	const urls = servers.map((server) => (server as { url: string }).url).sort();
	for (const used of [one, two, one]) {
		await gbench(used, "budget");
		for (let tries = 0; tries < 50; tries++) {
			if ((await named()).folder === used) break;
			await Bun.sleep(100);
		}
		// one project whichever checkout is used, and the servers of both
		expect(await named()).toEqual({ folder: used, name: "app", servers: urls });
	}
	left.abort();
	await gbench(one, "--stop");
	await gbench(two, "--stop");
}, 90_000);

test("a checkout with no run of its own reads the project's latest, and is told whose it is", async () => {
	const { scratch, folders, servers } = checkouts("one", "two");
	const [one, two] = folders as [string, string];
	const { gbench } = bench(scratch);
	await gbench(one, "attach", (servers[0] as { url: string }).url);
	await runGraph(gbench, one);
	// one checkout's runs alone: nothing to tell apart
	expect((await gbench(one, "show", "agent")).text).not.toContain("one@");
	for (const typed of ["agent/@last", "@last"]) {
		const shown = await gbench(two, "show", typed);
		expect(shown.text).toContain("agent/r1");
		expect(shown.text).toContain(`run from ${one}: this checkout has none`);
	}
	// and it never runs on the other one's server
	const refused = await runGraph(gbench, two);
	expect(refused.exit).not.toBe(0);
	expect((servers[0] as { runCount(): number }).runCount()).toBe(1);
}, 60_000);

test("three checkouts: --stop names who still uses the bench, and the last one ends it", async () => {
	const { scratch, folders, servers } = checkouts("one", "two", "three");
	const [one, two, three] = folders as [string, string, string];
	const { gbench, record } = bench(scratch);
	for (const [index, folder] of folders.entries())
		await gbench(folder, "attach", (servers[index] as { url: string }).url);
	const { pid } = record();
	const left = await gbench(one, "--stop");
	for (const folder of [two, three]) expect(left.text).toContain(folder);
	// its server gone, the third only ran commands: that is no use
	servers[2]?.stop();
	await Bun.sleep(9_000);
	// the project's graph is served still, by the second one: said down by the third's server alone, never marked so
	const rows = (await (
		await fetch(`http://127.0.0.1:${record().port}/api/activity?since=0`)
	).json()) as { text: string; mark?: string | null }[];
	// as bare gbench says it (round 2): "can't reach <url>: …"
	const down = rows.filter((row) => row.text.startsWith("can't reach "));
	expect(down).toHaveLength(1);
	expect(down[0]?.text).toStartWith(
		`can't reach ${(servers[2] as { url: string }).url}`,
	);
	expect(down[0]?.mark).toBeUndefined();
	expect((await gbench(two, "--stop")).text).toStartWith("stopped");
	expect(processIsAlive(pid)).toBe(false);
}, 90_000);

test("a removed worktree uses nothing, and its runs stay", async () => {
	const { scratch, folders, servers } = checkouts("one", "two");
	const [one, two] = folders as [string, string];
	const { gbench, record } = bench(scratch);
	await gbench(one, "attach", (servers[0] as { url: string }).url);
	// alone, its server is said as ever
	const alone = await pageRead(record().port, 1);
	expect(alone.servers[0]).not.toHaveProperty("checkout");
	await runGraph(gbench, one);
	rmSync(one, { recursive: true, force: true });
	expect((await gbench(two, "show", "agent/r1")).text).toContain("agent/r1");
	expect((await gbench(two, "--stop")).text).toStartWith("stopped");
	expect((await gbench(two, "show", "agent/r1")).text).toContain("agent/r1");
	await gbench(two, "--stop");
}, 60_000);

test("calls a second checkout's server captured while no bench ran reach the project's records, whichever checkout starts the next one", async () => {
	const { scratch, folders, servers } = checkouts("one", "two");
	const [one, two] = folders as [string, string];
	const { gbench, record } = bench(scratch);
	for (const [index, folder] of folders.entries())
		await gbench(folder, "attach", (servers[index] as { url: string }).url);
	await runGraph(gbench, two);
	await gbench(one, "--stop");
	await gbench(two, "--stop");
	const projects = join(scratch, "bench-home", "projects");
	const held = join(projects, folderHash(record().folder), "records.sqlite");
	const asked = <T>(sql: string) => {
		const database = new Database(held, { readonly: true });
		const rows = database.query(sql).all() as T[];
		database.close();
		return rows;
	};
	const [run] = asked<{ run_id: string }>("SELECT run_id FROM runs");
	// as the hook of the second checkout's server writes, in the project's one folder (T15b)
	const file = join(
		projects,
		folderHash(record().folder),
		"capture",
		"999999993.jsonl",
	);
	mkdirSync(join(file, ".."), { recursive: true });
	const lines = callLines(
		999_999_993,
		1,
		Date.now(),
		tagsOf("think", { run_id: (run as { run_id: string }).run_id }),
	);
	writeFileSync(file, `${lines.join("\n")}\n`);
	const count = () =>
		asked<{ n: number }>("SELECT COUNT(*) AS n FROM captured_calls")[0]?.n;
	expect(count()).toBe(0);
	await gbench(one);
	expect(count()).toBe(1);
	// read once: the second checkout's own start finds nothing new
	await gbench(two);
	expect(count()).toBe(1);
	await gbench(one, "--stop");
	await gbench(two, "--stop");
}, 60_000);

test("T15b: what any checkout's hook writes is kept by the one intake, each entry a run of its own checkout and commit", async () => {
	const { scratch, folders, servers } = checkouts("one", "two");
	const [one, two] = folders as [string, string];
	const { gbench, record } = bench(scratch);
	const projects = join(scratch, "bench-home", "projects");
	await gbench(one, "attach", (servers[0] as { url: string }).url);
	await runGraph(gbench, one);
	await gbench(one, "--stop");
	// the instance now runs for the second checkout alone; the project's hook.json is its to write
	await gbench(two);
	const captureFolder = join(projects, folderHash(record().folder), "capture");
	expect(existsSync(join(captureFolder, "hook.json"))).toBe(true);
	const held = join(projects, folderHash(record().folder), "records.sqlite");
	const asked = <T>(sql: string) => {
		const database = new Database(held, { readonly: true });
		const rows = database.query(sql).all() as T[];
		database.close();
		return rows;
	};
	const count = () =>
		asked<{ n: number }>("SELECT COUNT(*) AS n FROM captured_calls")[0]?.n;
	const before_ = count();
	// as an app hooked in the first checkout writes, with no gbench command run there
	writeFileSync(
		join(captureFolder, "999999994.jsonl"),
		`${[
			JSON.stringify({
				t: Date.now(),
				pid: 999_999_994,
				type: "status",
				phase: "load",
				cwd: one,
			}),
			JSON.stringify({
				t: Date.now(),
				pid: 999_999_994,
				type: "invoke",
				entry: "e-t15b",
				root_run_id: "e-t15b",
				graph: "agent",
				input: {},
				configurable: {},
			}),
			...callLines(999_999_994, 1, Date.now(), tagsOf("think", {})),
		].join("\n")}\n`,
	);
	const kept = Date.now() + 10_000;
	while (count() === before_ && Date.now() < kept) await Bun.sleep(200);
	expect(count()).toBe((before_ ?? 0) + 1);
	expect(
		asked<{ worktree: string; commit_sha: string }>(
			"SELECT r.worktree, r.commit_sha FROM entries e JOIN runs r ON r.run_id = e.run_id WHERE e.entry = 'e-t15b'",
		),
	).toEqual([
		{
			worktree: one,
			commit_sha: expect.stringMatching(/^[0-9a-f]{40}(\+[0-9a-f]+)?$/),
		},
	]);
	await gbench(two, "--stop");
}, 60_000);

test("another build never cuts a checkout's command in progress: it waits, then replaces it", async () => {
	const { scratch, main, folders } = checkouts("one");
	const [one] = folders as [string];
	const holding = serveAgent("agent", { holds: true });
	ends.push(holding.stop);
	const older = bench(scratch, "build-a");
	await older.gbench(one, "attach", holding.url);
	const { pid } = older.record();
	const running = older.start(
		one,
		"run",
		"agent",
		"--input",
		"{}",
		"--ok",
		"a stand-in, nothing paid",
	);
	for (let tries = 0; tries < 100 && holding.runCount() === 0; tries++)
		await Bun.sleep(100);
	const newer = bench(scratch, "build-b");
	const replacing = newer.gbench(main);
	await Bun.sleep(3_000);
	expect(processIsAlive(pid)).toBe(true);
	holding.release();
	expect(await running.exited).toBe(0);
	expect((await replacing).exit).toBe(0);
	expect(processIsAlive(pid)).toBe(false);
	// the instance that replaced it watches for both: the first checkout's server is still its own
	expect((await newer.gbench(one, "show", "agent/@last")).text).toContain(
		"agent/r1",
	);
	await newer.gbench(main, "--stop");
	await newer.gbench(one, "--stop");
}, 90_000);

test("two homes on one folder are two addresses; the default home's stays the folder's own", async () => {
	const { hashedPort } = await import("./folder-port");
	const folder = "C:\\projects\\app";
	const user = join("C:\\", "Users", "someone");
	const own = hashedPort(folder, join(user, ".graph-bench"), user);
	const test = hashedPort(folder, join(user, ".graph-bench-test"), user);
	const other = hashedPort(folder, join(user, ".graph-bench-nr"), user);
	expect(new Set([own, test, other]).size).toBe(3);
	// as every build before this one derived it: an address kept in a bookmark still opens
	const { folderHash } = await import("../lib/folder-hash");
	expect(own).toBe(
		47_100 + (Number.parseInt(folderHash(folder).slice(0, 8), 16) % 500),
	);
});

test("gbench.json in a branch only is still the repository's project", async () => {
	const { scratch, main, folders } = checkouts("one");
	const [one] = folders as [string];
	writeFileSync(join(one, "gbench.json"), "{}");
	const { gbench, record } = bench(scratch);
	const brief = await gbench(join(one, "packages", "graph"));
	expect(brief.exit).toBe(0);
	expect(record().folder).toBe(main);
	expect(brief.text).not.toContain("earlier");
	await gbench(one, "--stop");
}, 60_000);

test("the command that upgrades older records says where they are kept; one that cannot keep them is refused", async () => {
	const { scratch, main, folders } = checkouts("one");
	const [one] = folders as [string];
	const { gbench } = bench(scratch);
	// T15: one project a repository, whichever of its folders the command runs in: its records are the main checkout's
	const key = folderHash(main);
	const held = join(scratch, "bench-home", "projects", key);
	const records = Records.open(main, {
		home: scratch,
		clock: () => new Date(),
	});
	records.close();
	mkdirSync(join(scratch, "bench-home", "projects"), { recursive: true });
	cpSync(join(scratch, ".graph-bench", "projects", key), held, {
		recursive: true,
	});
	const raw = new Database(join(held, "records.sqlite"));
	for (const n of [1, 2, 3])
		raw.run(
			"INSERT INTO experiments (n, question, state, setup, opened) VALUES (?, 'Warmer?', 'ended', '{}', '')",
			[n],
		);
	raw.run(
		"INSERT INTO comparisons (experiment, setup, at) VALUES (1, '{}', '')",
	);
	raw.run("CREATE TABLE grades (id INTEGER)");
	raw.run("INSERT INTO grades VALUES (1), (2)");
	raw.run("UPDATE schema_version SET version = 9");
	raw.close();
	const copy = join(held, "records-schema9.sqlite");
	mkdirSync(join(`${copy}.partial`, "in-the-way"), { recursive: true });
	const here = join(one, "packages", "graph");
	const refused = await gbench(here);
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("records not opened, nothing changed");
	rmSync(`${copy}.partial`, { recursive: true });
	const line = `records upgraded, schema 9 → 13: 3 experiments made before it are removed; runs, calls, recordings and labs stay, and what the experiments cost today still counts on its budget\nthe records as they were: ${copy}, kept until `;
	// a verb says it as the bare command does, once
	expect((await gbench(here, "record")).text).toContain(line);
	expect((await gbench(here)).text).not.toContain("as they were");
	expect((await gbench(here, "purge")).text).toContain(`not purged: ${copy}`);
	expect(
		(await gbench(here, "purge", "--all", "--ok", "delete it all")).text,
	).toContain(`removed ${copy}`);
	expect(existsSync(copy)).toBe(false);
	await gbench(here, "--stop");
}, 60_000);

test("T15b: the checkouts' earlier records gathered into the project at its first start, an earlier build's bench on them replaced first, said once, read from any checkout", async () => {
	const { scratch, main, folders } = checkouts("one", "two");
	const [one, two] = folders as [string, string];
	const { gbench, start } = bench(scratch);
	const leave = (folder: string, schema: number) => {
		const benchHome = join(scratch, "bench-home");
		// opened as a build before this one did, under the folder's own name, then moved beside this home's instances
		const records = Records.open(folder, {
			home: scratch,
			clock: () => new Date(),
		});
		records.runs.create({
			graphId: "agent",
			name: "r1",
			threadId: "t",
			runId: folder,
			startedBy: "graph-bench",
			byBench: true,
			worktree: folder,
			commit: "c",
			status: "success",
		});
		records.close();
		const key = folderHash(folder);
		if (schema !== 9) {
			const raw = new Database(
				join(scratch, ".graph-bench", "projects", key, "records.sqlite"),
			);
			raw.run("UPDATE schema_version SET version = ?", [schema]);
			raw.close();
		}
		mkdirSync(join(benchHome, "projects"), { recursive: true });
		mkdirSync(join(benchHome, "instances"), { recursive: true });
		cpSync(
			join(scratch, ".graph-bench", "projects", key),
			join(benchHome, "projects", key),
			{ recursive: true },
		);
		writeFileSync(
			join(benchHome, "instances", `${key}.json`),
			JSON.stringify({ folder, port: 47_100, secret: "s", pid: null }),
		);
	};
	const graph = join(main, "packages", "graph");
	leave(one, 9);
	leave(graph, 8);
	// a bench of an earlier build serving the worktree's own records, as the client's still runs at the landing
	const earlier = join(
		scratch,
		"bench-home",
		"instances",
		`${folderHash(one)}.json`,
	);
	const port = 47_861;
	writeFileSync(
		earlier,
		JSON.stringify({ folder: one, port, secret: "s", pid: null }),
	);
	const served = start(one, "__serve-instance", one, one);
	ends.push(() => {
		if (processIsAlive(served.pid)) process.kill(served.pid);
	});
	writeFileSync(
		earlier,
		JSON.stringify({
			folder: one,
			port,
			secret: "s",
			pid: served.pid,
			startedAt: new Date().toISOString(),
		}),
	);
	const up = Date.now() + 15_000;
	while (
		!(await fetch(`http://127.0.0.1:${port}/`).then(
			() => true,
			() => false,
		))
	) {
		if (Date.now() > up) throw new Error("the earlier bench never answered");
		await Bun.sleep(200);
	}
	// T56: started by a command that is no brief, the gather waits for the first brief to say it, once
	const shown = await gbench(two, "show", "agent/r1");
	expect(processIsAlive(served.pid)).toBe(false);
	expect(shown.text).toContain("agent/r1");
	expect(shown.text).not.toContain("gathered");
	const brief = await gbench(two);
	expect(brief.text).toMatch(
		/records of 2 checkouts gathered into this project on \d{4}-\d\d-\d\d \d\d:\d\d: (one|graph) kept, (one|graph) dropped \(what they spent today counted on its budget\); copies in /,
	);
	expect(brief.text).toContain(
		join(
			scratch,
			"bench-home",
			"projects",
			folderHash(main),
			"checkout-copies",
		),
	);
	expect((await gbench(two)).text).not.toContain("gathered");
	expect(
		existsSync(
			join(scratch, "bench-home", "instances", `${folderHash(one)}.json`),
		),
	).toBe(false);
	await gbench(two, "--stop");
	// a second start gathers nothing
	rmSync(one, { recursive: true, force: true });
	expect((await gbench(two)).text).not.toContain("gathered");
	expect((await gbench(two, "show", "agent/r1")).text).toContain("agent/r1");
	await gbench(two, "--stop");
}, 60_000);

test("a line on a version's files is out before the command ends; a worktree is read from the shell's folder", async () => {
	const { scratch, main, folders } = checkouts("one", "v1");
	const [one, v1] = folders as [string, string];
	const fake = join(import.meta.dir, "..", "versions", "fixtures");
	const serve = `"${process.execPath}" "${join(fake, "fake-agent-server.ts")}" {port} warming`;
	for (const folder of [one, v1, main]) {
		writeFileSync(
			join(folder, "gbench.json"),
			JSON.stringify({ versions: { serve, copy: ["private.txt"] } }),
		);
		writeFileSync(join(folder, ".gitignore"), "private.txt\n");
		git(folder, "add", ".");
		git(folder, "commit", "-qm", "served");
	}
	// a copied file this version's commit holds itself
	writeFileSync(join(v1, "private.txt"), "v1");
	git(v1, "add", "--force", "private.txt");
	git(v1, "commit", "-qm", "changed");
	writeFileSync(join(one, "private.txt"), "one");
	const { gbench, start, record } = bench(scratch);
	const held = Records.open(main, { home: scratch, clock: () => new Date() });
	recordConversations(held, 6, { graph: "agent_js" });
	setDailyBudget(held, 5, "go on", new Date().toISOString());
	held.close();
	cpSync(
		join(scratch, ".graph-bench", "projects"),
		join(scratch, "bench-home", "projects"),
		{ recursive: true },
	);
	const here = join(one, "packages", "graph");
	writeFileSync(
		join(here, "experiment.yaml"),
		FILE.replace("  final: shop/send\n", "")
			.replaceAll("shop/", "agent_js/")
			.replace(
				"  cases: {}\n",
				listOf(["r1", "r2", "r3", "r4", "r5", "r6"], "agent_js"),
			),
	);
	// its stand-in server runs nothing: the experiment is there, and the version is served beside the original
	const opened = await gbench(here, "start", "experiment.yaml");
	expect(opened.text).toContain(
		`\n  open it for the person: http://localhost:${record(main).port}/#exp:1\n`,
	);
	const trying = start(
		here,
		"try",
		join("..", "..", "..", "v1"),
		"--cases",
		"6",
	);
	const line =
		"v1 is served with the private.txt its commit holds, not this checkout's";
	let said = "";
	const decoder = new TextDecoder();
	for await (const chunk of trying.stderr) {
		said += decoder.decode(chunk);
		if (said.includes(line)) break;
	}
	expect(said).toContain(line);
	expect(said).toContain("v1 · changed");
	// said while its server was still starting
	expect(trying.exitCode).toBeNull();
	const answer = await new Response(trying.stdout).text();
	expect(await trying.exited).not.toBe(0);
	expect(answer).not.toContain(line);
	// the version by its commit, no version of the experiment as nothing of it ran: another commit there since is another one
	expect(answer).toMatch(/next: gbench try [0-9a-f]{7}\b/);
	// the bench killed outright in the middle: not finished, and the same line is the next one
	const cut = start(here, "try", join("..", "..", "..", "v1"), "--cases", "6");
	for await (const chunk of cut.stderr)
		if (decoder.decode(chunk).includes("v1 · changed")) break;
	// SIGKILL: off Windows a bench told to end by any other signal ends its servers itself, as it closes
	process.kill(record(main).pid, "SIGKILL");
	const told = await new Response(cut.stdout).text();
	expect(await cut.exited).toBe(3);
	expect(told).toContain("the same line goes on");
	expect(told).toMatch(/next: gbench try '?\.\./);
	// SH-4: killed, it could end none of its servers: the stop does, and says so
	const left = serverPidsIn(join(scratch, "bench-home", "projects"));
	expect(left.map(processIsAlive)).toEqual([true, true]);
	expect((await gbench(one, "--stop")).text).toStartWith(
		"no instance running; 2 version servers a killed bench had left are stopped",
	);
	expect(left.map(processIsAlive)).toEqual([false, false]);
	expect((await gbench(one, "--stop")).text).toBe("no instance running\n");
}, 90_000);

/** The version servers written down in the one project of a home, by PID. */
function serverPidsIn(projects: string): number[] {
	const [project = ""] = readdirSync(projects);
	const records = new Database(join(projects, project, "records.sqlite"), {
		readonly: true,
	});
	const rows = records
		.query<{ pid: number }, []>(
			"SELECT pid FROM versions WHERE pid IS NOT NULL ORDER BY name",
		)
		.all();
	records.close();
	return rows.map(({ pid }) => pid);
}

test("a line typed from a subfolder is given back with its input file where it is, never under the project's root", async () => {
	const { scratch, folders, servers } = checkouts("one");
	const [one] = folders as [string];
	const [server] = servers as [ReturnType<typeof serveAgent>];
	const { gbench } = bench(scratch);
	await gbench(one, "attach", server.url);
	const below = join(one, "docs");
	mkdirSync(below, { recursive: true });
	const input = join(below, "in.json");
	writeFileSync(input, "{}");
	const asked = await gbench(below, "run", "agent", "--input-file", "in.json");
	expect(asked.exit).toBe(2);
	expect(asked.text).toContain("ask: ");
	expect(asked.text).toContain(input);
	expect(asked.text).not.toContain(join(one, "in.json"));
}, 60_000);
