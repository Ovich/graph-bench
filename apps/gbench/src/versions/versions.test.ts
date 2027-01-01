// A version's life with a stand-in server (node-replay §3): gbench.json read, the singular key refused, installed once,
// copies put in then deleted, ready waited on and timed out, stopped with its port free; every version replayed from one
// worktree of the bench's, whatever becomes of the folder and the branch it was committed in.

import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git } from "../lib/git-fixture";
import { Records } from "../records";
import {
	VersionRefused,
	VersionServerEnded,
	Versions,
	type VersionsAt,
} from ".";
import { STAND_IN_HOOK } from "./fixtures/stand-in-hook";
import { projectPlaceOf } from "./reading/project-config";

const root = mkdtempSync(join(tmpdir(), "gbench-versions-"));
const fixtures = join(import.meta.dir, "fixtures").replaceAll("\\", "/");
const bun = process.execPath.replaceAll("\\", "/");
const opened: ReturnType<typeof Records.open>[] = [];

// T129: each stop waits on its own bounds (its server's PID tree, its port free); under load that is past the hook's
// default 5 s, and a stop cut short would run on into the next file, its servers stopped as not this file's
afterAll(async () => {
	for (const records of opened) {
		await Versions.stop({ records, folder: "" }, "all").catch(() => {});
		records.close();
	}
	rmSync(root, { recursive: true, force: true });
}, 60_000);

/** A repository with gbench.json, a gitignored `.env` and fixtures folder, and a worktree `v1` changing one file. */
function project(name: string, serveMode = "") {
	const repo = join(root, name, "repo");
	mkdirSync(join(repo, "fixtures"), { recursive: true });
	writeFileSync(
		join(repo, "gbench.json"),
		JSON.stringify({
			versions: {
				install: `"${bun}" "${fixtures}/fake-install.ts"`,
				serve: `"${bun}" "${fixtures}/fake-agent-server.ts" {port} ${serveMode}`,
				copy: [".env", "fixtures/"],
			},
		}),
	);
	writeFileSync(join(repo, "graph.ts"), "export const a = 1;\n");
	writeFileSync(join(repo, ".gitignore"), ".env\nfixtures/\ninstalls.txt\n");
	writeFileSync(join(repo, ".env"), "SECRET=never-read\n");
	writeFileSync(join(repo, "fixtures", "case.json"), "{}");
	git(repo, "init", "-q", "-b", "main");
	git(repo, "add", ".");
	git(repo, "commit", "-qm", "one");
	const worktree = join(root, name, "wt-v1");
	git(repo, "worktree", "add", "-q", "-b", "v1", worktree);
	writeFileSync(
		join(worktree, "graph.ts"),
		"export const a = 2;\nexport const b = 3;\n",
	);
	git(worktree, "commit", "-qam", "two");
	const records = Records.open(repo, {
		home: join(root, name, "home"),
		clock: () => new Date(),
	});
	opened.push(records);
	return { repo, worktree, at: { records, folder: repo } as VersionsAt };
}

/** What the folder has committed, as a version. */
const added = (at: VersionsAt, folder: string) =>
	Versions.ofCommit(at, Versions.committedIn(folder));

/** The one worktree every version but the original is served from. */
const replayedIn = ({ records }: VersionsAt) =>
	join(records.project.recordsFolder, "versions", "replayed");

/** How many times the stand-in server was started in that worktree. */
const startsOf = (at: VersionsAt): number =>
	readFileSync(join(replayedIn(at), "starts.txt"), "utf8")
		.trim()
		.split("\n").length;

function commit(folder: string, files: Record<string, string>, why: string) {
	for (const [path, text] of Object.entries(files))
		writeFileSync(join(folder, path), text);
	git(folder, "add", ".");
	git(folder, "commit", "-qm", why);
}

/** On ::1, where the fake server listens: `localhost` is 127.0.0.1 first on some machines, which no server answers. */
function portAnswers(port: number): Promise<boolean> {
	return new Promise((resolve) => {
		const socket = connect({ port, host: "::1" });
		socket.once("connect", () => {
			socket.destroy();
			resolve(true);
		});
		socket.once("error", () => resolve(false));
	});
}

describe("gbench.json", () => {
	test("is read; the singular key is refused with the rename as next", () => {
		const { repo } = project("config");
		expect(projectPlaceOf(repo).config.versions.copy).toEqual([
			".env",
			"fixtures/",
		]);
		writeFileSync(
			join(repo, "gbench.json"),
			JSON.stringify({ version: { serve: "x {port}" } }),
		);
		const refusal = (() => {
			try {
				projectPlaceOf(repo);
			} catch (error) {
				return error as VersionRefused;
			}
		})();
		expect(refusal).toBeInstanceOf(VersionRefused);
		expect(refusal?.message).toContain('the key is "versions"');
		expect(refusal?.next[0]).toContain('rename "version" to "versions"');
	});
});

describe("a commit as a version", () => {
	test("numbered by the bench, its words its last commit's; a subfolder names its root; the same commit is the same version", async () => {
		const { worktree, at } = project("subfolder");
		mkdirSync(join(worktree, "apps", "graph"), { recursive: true });
		const v1 = added(at, join(worktree, "apps", "graph"));
		expect(v1).toMatchObject({ name: "v1", why: "two", worktree });
		// node-replay#D18: no original pinned, the checkout's HEAD is
		expect(at.records.versions.get("original")?.ref).toBe("HEAD");
		expect(added(at, worktree).name).toBe("v1");
	});

	test("the next commit of the same folder is the next version, the one before it stays itself", () => {
		const { worktree, at } = project("next");
		const v1 = added(at, worktree);
		commit(worktree, { "graph.ts": "export const a = 5;\n" }, "five");
		expect(added(at, worktree)).toMatchObject({ name: "v2", why: "five" });
		expect(Versions.named(at, "v1")).toEqual(v1);
		// named when the line was typed, whatever is committed since
		const typed = Versions.committedIn(worktree);
		commit(worktree, { "graph.ts": "export const a = 6;\n" }, "six");
		expect(Versions.ofCommit(at, typed).name).toBe("v2");
	});

	test("the very code of another or of the original, no checkout, a clone: refused, none made; files not committed, named", () => {
		const { repo, worktree, at } = project("refused");
		added(at, worktree);
		const whyOf = (folder: string) => {
			try {
				return added(at, folder).name;
			} catch (error) {
				return (error as VersionRefused).message;
			}
		};
		writeFileSync(join(worktree, "graph.ts"), "export const a = 9;\n");
		writeFileSync(join(worktree, "new-node.ts"), "export const n = 1;\n");
		expect(Versions.committedIn(worktree).uncommitted).toEqual([
			"graph.ts",
			"new-node.ts",
		]);
		// its commit is v1's all the same
		expect(whyOf(worktree)).toBe("v1");
		const same = join(root, "refused", "same");
		git(repo, "worktree", "add", "-q", "-b", "same", same, "v1");
		commit(same, { "notes.txt": "a\n" }, "a file");
		git(same, "rm", "-q", "notes.txt");
		git(same, "commit", "-qm", "and back");
		expect(whyOf(same)).toContain(
			"has committed the very code of v1: one code",
		);
		writeFileSync(join(repo, "beside.txt"), "x\n");
		expect(whyOf(repo)).toEndWith(
			"has committed the original's very code: commit a change first (1 file not committed: beside.txt)",
		);
		expect(whyOf(join(root, "refused", "nowhere"))).toContain(
			"is not a git checkout",
		);
		const clone = join(root, "refused", "clone");
		git(repo, "clone", "-q", repo, clone);
		commit(clone, { "graph.ts": "export const a = 7;\n" }, "elsewhere");
		expect(whyOf(clone)).toContain("no commit ");
		expect(
			at.records.versions
				.list()
				.map(({ name }) => name)
				.sort(),
		).toEqual(["original", "v1"]);
	}, 30_000);
});

describe("a version's server", () => {
	test("installed once, copies in while up, stopped with its port free and copies gone", async () => {
		const { worktree, at } = project("life");
		const original = await Versions.pinOriginal(at, "main");
		expect(original.original).toBe(true);
		added(at, worktree);

		const first = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		expect(first.installed).toBe(true);
		expect(first.url).toBe(`http://localhost:${first.port}`);
		expect(first.port).not.toBe(2024);
		expect((await fetch(`${first.url}/ok`)).ok).toBe(true);
		const copy = replayedIn(at);
		expect(readFileSync(join(copy, "graph.ts"), "utf8")).toContain("a = 2");
		expect(readFileSync(join(copy, ".env"), "utf8")).toBe(
			"SECRET=never-read\n",
		);
		expect(existsSync(join(copy, "fixtures", "case.json"))).toBe(true);
		// the agent's own folder is given nothing
		expect(existsSync(join(worktree, ".env"))).toBe(false);
		expect(existsSync(join(worktree, "installs.txt"))).toBe(false);
		const again = await Versions.serve(at, "v1", { hook: STAND_IN_HOOK });
		expect(again).toMatchObject({ reused: true, port: first.port });

		await Versions.stop(at, "v1");
		expect(await portAnswers(first.port)).toBe(false);
		expect(existsSync(join(copy, ".env"))).toBe(false);
		expect(existsSync(join(copy, "fixtures"))).toBe(false);

		const second = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		expect(second.installed).toBe(false);
		expect(readFileSync(join(copy, "installs.txt"), "utf8")).toBe(
			"installed\n",
		);
		await Versions.stop(at, "all");
		expect(await portAnswers(second.port)).toBe(false);
	}, 60_000);

	test("every server loads the store hook: NODE_OPTIONS its env file's with the hook's, its own capture folder and hook.json, the seeds' folder; one started with another hook is started again (store-capture 17b)", async () => {
		const { repo, worktree, at } = project("hooked");
		await Versions.pinOriginal(at, "main");
		commit(
			worktree,
			{
				"langgraph.json": JSON.stringify({
					graphs: { a: "./graph.ts:a" },
					env: ".env",
				}),
			},
			"served",
		);
		writeFileSync(
			join(repo, ".env"),
			"NODE_OPTIONS=--max-old-space-size=512\n",
		);
		added(at, worktree);
		const first = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		const folder = Versions.captureFolderOf(at.records, "v1");
		expect(
			JSON.parse(readFileSync(join(folder, "started-with.json"), "utf8")),
		).toEqual({
			NODE_OPTIONS: "--max-old-space-size=512 --import stand-in",
			GBENCH_STORE_SEEDS: Versions.storeSeedsFolderOf(at.records),
		});
		expect(JSON.parse(readFileSync(join(folder, "hook.json"), "utf8"))).toEqual(
			{
				servedGraphs: ["a"],
			},
		);
		// the copied env file is never edited
		expect(readFileSync(join(replayedIn(at), ".env"), "utf8")).toBe(
			"NODE_OPTIONS=--max-old-space-size=512\n",
		);
		const other = { ...STAND_IN_HOOK, nodeFile: "another/capture.mjs" };
		const second = await Versions.serve(at, "v1", {
			hook: other,
			readyLimitS: 30,
		});
		expect(second.reused).toBe(false);
		expect(second.port).not.toBe(first.port);
		await Versions.stop(at, "all");
	}, 60_000);

	test("T69: a version server's hook.json takes store.seed from the caller's checkout, its gbench.json uncommitted", async () => {
		const { repo, worktree, at } = project("bench-setup");
		await Versions.pinOriginal(at, "main");
		const config = JSON.parse(readFileSync(join(repo, "gbench.json"), "utf8"));
		commit(
			worktree,
			{
				"langgraph.json": JSON.stringify({ graphs: { a: "./graph.ts:a" } }),
			},
			"served",
		);
		const seed = [["documents", "{userId}"]];
		writeFileSync(
			join(repo, "gbench.json"),
			JSON.stringify({ ...config, store: { seed } }),
		);
		added(at, worktree);
		await Versions.serve(at, "v1", { hook: STAND_IN_HOOK, readyLimitS: 30 });
		const folder = Versions.captureFolderOf(at.records, "v1");
		expect(JSON.parse(readFileSync(join(folder, "hook.json"), "utf8"))).toEqual(
			{ servedGraphs: ["a"], seed },
		);
		await Versions.stop(at, "all");
	}, 60_000);

	test("a server up whose copied file changed since it started is started again on another port, and says which file (T17)", async () => {
		const { repo, worktree, at } = project("moved");
		await Versions.pinOriginal(at, "main");
		added(at, worktree);
		const said: string[] = [];
		at.say = (line) => said.push(line);
		const first = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		writeFileSync(join(repo, ".env"), "SECRET=changed\n");
		const moved = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		expect(moved.port).not.toBe(first.port);
		expect(moved.log).toBe(first.log);
		expect(said).toContain(
			"v1: its server started again, its .env changed since it started",
		);
		await Versions.stop(at, "all");
	}, 60_000);

	test("the original pinned again at another commit is installed again in its new worktree (SH-MJ1)", async () => {
		const { repo, at } = project("repin");
		await Versions.pinOriginal(at, "main");
		expect(
			(
				await Versions.serve(at, "original", {
					hook: STAND_IN_HOOK,
					readyLimitS: 30,
				})
			).installed,
		).toBe(true);
		writeFileSync(join(repo, "graph.ts"), "export const a = 3;\n");
		git(repo, "commit", "-qam", "two");
		const repinned = await Versions.pinOriginal(at, "main");
		const served = await Versions.serve(at, "original", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		expect(served.installed).toBe(true);
		expect(existsSync(join(repinned.worktree, "installs.txt"))).toBe(true);
		await Versions.stop(at, "all");
	}, 60_000);

	test("pinned again, the old worktree is removed without following a junction in it: what it points to is kept", async () => {
		const { repo, at } = project("junction");
		const held = await Versions.pinOriginal(at, "main");
		await Versions.serve(at, "original", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		await Versions.stop(at, "all");
		const outside = join(root, "junction", "shared-modules");
		mkdirSync(outside, { recursive: true });
		writeFileSync(join(outside, "keep.txt"), "shared\n");
		symlinkSync(outside, join(held.worktree, "shared"), "junction");
		writeFileSync(join(repo, "graph.ts"), "export const a = 4;\n");
		git(repo, "commit", "-qam", "two");
		await Versions.pinOriginal(at, "main");
		expect(existsSync(held.worktree)).toBe(false);
		expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("shared\n");
	}, 60_000);

	test("its log holds what the server printed, stdout and stderr, through the shell (FIX2)", async () => {
		const { at } = project("logged");
		await Versions.pinOriginal(at, "main");
		await Versions.serve(at, "original", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		const log = Versions.named(at, "original").log ?? "";
		const printed = readFileSync(log, "utf8");
		expect(printed).toContain("fake server on ");
		expect(printed).toContain("fake server: a line on stderr");
		await Versions.stop(at, "all");
	}, 60_000);

	test("a switch gives what a new folder would, the lockfile the same: built again from its own source, a package that builds itself from it too, and nothing the one before wrote or ignored", async () => {
		const { worktree, at } = project("switch");
		commit(
			worktree,
			{
				"yarn.lock": "# lock\n",
				"tone.txt": "kind",
				".gitignore": ".env\nfixtures/\ninstalls.txt\nnode_modules/\nbuilt/\n",
			},
			"kind",
		);
		added(at, worktree);
		commit(worktree, { "tone.txt": "short" }, "short");
		added(at, worktree);
		const copy = replayedIn(at);
		const built = () => readFileSync(join(copy, "built", "tone.txt"), "utf8");
		const installed = async (name: string) =>
			(await Versions.serve(at, name, { hook: STAND_IN_HOOK, readyLimitS: 30 }))
				.installed;
		expect(await installed("v1")).toBe(true);
		expect(built()).toBe("kind");
		const packaged = () =>
			readFileSync(join(copy, "node_modules", "client", "made.txt"), "utf8");
		expect(packaged()).toBe("kind");
		// what a run or a build leaves, ignored or not
		writeFileSync(join(copy, "built", "leftover.js"), "");
		writeFileSync(join(copy, "notes.txt"), "");
		expect(await installed("v2")).toBe(true);
		expect(built()).toBe("short");
		expect(existsSync(join(copy, "built", "leftover.js"))).toBe(false);
		expect(existsSync(join(copy, "notes.txt"))).toBe(false);
		expect(packaged()).toBe("short");
		await Versions.stop(at, "all");
		// the same commit and nothing missing: as it is
		expect(await installed("v2")).toBe(false);
		await Versions.stop(at, "all");
		rmSync(join(copy, "node_modules"), { recursive: true });
		expect(await installed("v2")).toBe(true);
		expect(await installed("v1")).toBe(true);
		expect(built()).toBe("kind");
		await Versions.stop(at, "all");
	}, 60_000);

	test("T19: a switch that changes no lockfile, manifest or self-building package keeps the lockfile's install; one that changes such a package installs again", async () => {
		const { repo, worktree, at } = project("kept");
		// the project's own config: its lockfile installs, no command of its own
		const config = JSON.parse(readFileSync(join(repo, "gbench.json"), "utf8"));
		delete config.versions.install;
		writeFileSync(join(repo, "gbench.json"), JSON.stringify(config));
		commit(
			worktree,
			{
				"gbench.json": JSON.stringify(config),
				"package.json": JSON.stringify({
					name: "kept",
					dependencies: { local: "file:./local" },
				}),
				"prompt.txt": "kind",
				".gitignore": ".env\nfixtures/\nnode_modules/\n",
			},
			"packaged",
		);
		mkdirSync(join(worktree, "local"));
		mkdirSync(join(worktree, "client"));
		commit(
			worktree,
			{
				"local/package.json": JSON.stringify({
					name: "local",
					version: "1.0.0",
				}),
				"client/package.json": JSON.stringify({
					name: "client",
					scripts: { postinstall: "echo built" },
				}),
				"client/schema.txt": "one",
			},
			"packages",
		);
		spawnSync(bun, ["install"], { cwd: worktree, windowsHide: true });
		commit(worktree, {}, "locked");
		added(at, worktree);
		const copy = replayedIn(at);
		const served = async (name: string) => {
			const started = performance.now();
			const { installed } = await Versions.serve(at, name, {
				hook: STAND_IN_HOOK,
				readyLimitS: 30,
			});
			await Versions.stop(at, "all");
			return { installed, ms: Math.round(performance.now() - started) };
		};
		const first = await served("v1");
		expect(first.installed).toBe(true);
		writeFileSync(join(copy, "notes.txt"), "");
		commit(worktree, { "prompt.txt": "short" }, "prompt only");
		added(at, worktree);
		const promptOnly = await served("v2");
		expect(promptOnly.installed).toBe(false);
		expect(existsSync(join(copy, "node_modules", "local"))).toBe(true);
		// what the one before wrote goes all the same
		expect(existsSync(join(copy, "notes.txt"))).toBe(false);
		expect(readFileSync(join(copy, "prompt.txt"), "utf8")).toBe("short");
		commit(worktree, { "client/schema.txt": "two" }, "schema");
		added(at, worktree);
		expect((await served("v3")).installed).toBe(true);
		console.log(
			`T19 switch: installed ${first.ms} ms, prompt only kept ${promptOnly.ms} ms`,
		);
	}, 120_000);

	test("a link a version's run left is unlinked at the switch, never followed; an install cut off is run again", async () => {
		const { repo, worktree, at } = project("cut");
		added(at, worktree);
		commit(worktree, { "graph.ts": "export const a = 3;\n" }, "three");
		added(at, worktree);
		await Versions.serve(at, "v1", { hook: STAND_IN_HOOK, readyLimitS: 30 });
		const outside = join(root, "cut", "outside");
		mkdirSync(outside);
		writeFileSync(join(outside, "keep.txt"), "kept\n");
		mkdirSync(join(replayedIn(at), "left"));
		symlinkSync(outside, join(replayedIn(at), "left", "link"), "junction");
		const config = readFileSync(join(repo, "gbench.json"), "utf8");
		writeFileSync(
			join(repo, "gbench.json"),
			config.replace("fake-install.ts", "no-such-install.ts"),
		);
		await expect(
			Versions.serve(at, "v2", { hook: STAND_IN_HOOK }),
		).rejects.toThrow("install");
		expect(existsSync(join(replayedIn(at), "left"))).toBe(false);
		expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("kept\n");
		writeFileSync(join(repo, "gbench.json"), config);
		expect(
			(await Versions.serve(at, "v2", { hook: STAND_IN_HOOK, readyLimitS: 30 }))
				.installed,
		).toBe(true);
		await Versions.stop(at, "all");
	}, 60_000);

	test("not ready in time: refused with its log, its process stopped, its port free", async () => {
		const { worktree, at } = project("never", "never-ready");
		await Versions.pinOriginal(at, "main");
		added(at, worktree);
		const refusal = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 2,
		}).catch((error: VersionRefused) => error);
		expect(refusal).toBeInstanceOf(VersionRefused);
		expect((refusal as VersionRefused).message).toMatch(
			/v1 not ready: .*its log: .*[0-9a-f]{7}\.log/,
		);
		const stopped = Versions.named(at, "v1");
		expect(stopped.pid).toBeUndefined();
		expect(existsSync(join(replayedIn(at), ".env"))).toBe(false);
	}, 60_000);

	test("two callers at once share one start: the second finds the server ready, its copied files in place", async () => {
		const { at } = project("together", "slow-start");
		await Versions.pinOriginal(at, "main");
		const serve = () =>
			Versions.serve(at, "original", { hook: STAND_IN_HOOK, readyLimitS: 30 });
		const first = serve();
		// the second is typed while the first's server is up and not yet answering
		while (!at.records.versions.get("original")?.pid) await Bun.sleep(20);
		const [one, two] = await Promise.all([first, serve()]);
		expect(two.pid).toBe(one.pid);
		expect([one.reused, two.reused]).toEqual([false, true]);
		const folder = Versions.servedFolderOf(at, "original");
		expect(existsSync(join(folder, ".env"))).toBe(true);
		expect(readFileSync(join(folder, "starts.txt"), "utf8")).toBe("slow\n");
	}, 60_000);

	test("a start that failed never holds the next one back", async () => {
		const { worktree, at } = project("after-failed", "crash");
		await Versions.pinOriginal(at, "main");
		added(at, worktree);
		const serve = () =>
			Versions.serve(at, "v1", { hook: STAND_IN_HOOK, readyLimitS: 30 }).catch(
				(error: VersionRefused) => error,
			);
		for (const each of await Promise.all([serve(), serve()]))
			expect(each).toBeInstanceOf(VersionServerEnded);
		expect(startsOf(at)).toBe(2);
	}, 60_000);

	test("a server with a replay still out is not stopped for another version: it waits, and says for what", async () => {
		const { worktree, at } = project("held");
		await Versions.pinOriginal(at, "main");
		added(at, worktree);
		commit(worktree, { "graph.ts": "export const a = 9;\n" }, "three");
		added(at, worktree);
		const said: string[] = [];
		const saying = { ...at, say: (line: string) => said.push(line) };
		const serve = (name: string, more: object = {}) =>
			Versions.serve(saying, name, { hook: STAND_IN_HOOK, ...more });
		const first = await serve("v1");
		const replay = Promise.withResolvers<void>();
		Versions.usesServers(
			at.records,
			Versions.named(at, "v1"),
			replay.promise,
			"replay",
		);
		// a line left meanwhile stops nothing and holds nobody back
		const left = Promise.withResolvers<void>();
		const dropped = serve("v2", { left: left.promise }).catch(
			(error: VersionRefused) => error,
		);
		await Bun.sleep(300);
		left.resolve();
		expect(await dropped).toBeInstanceOf(VersionRefused);
		expect((await serve("v1")).pid).toBe(first.pid);
		let isStarted = false;
		const second = serve("v2").then((served) => {
			isStarted = true;
			return served;
		});
		await Bun.sleep(1_500);
		expect(isStarted).toBe(false);
		expect(await portAnswers(first.port)).toBe(true);
		expect(said).toContain(
			"v2's server waits: 1 replay still out on v1's, in the folder it runs in",
		);
		replay.resolve();
		expect((await second).pid).not.toBe(first.pid);
		await Versions.stop(at, "all");
	}, 60_000);

	test("the server a seeded run is on is not restarted for another caller until the run is over", async () => {
		const { repo, at } = project("seeded-held");
		await Versions.pinOriginal(at, "main");
		const run = Promise.withResolvers<void>();
		const first = await Versions.serve(at, "original", {
			hook: STAND_IN_HOOK,
			until: run.promise,
		});
		// another checkout's env file, or a changed one: the server is started again
		writeFileSync(join(repo, ".env"), "SECRET=another\n");
		let isStarted = false;
		const second = Versions.serve({ ...at, source: undefined }, "original", {
			hook: STAND_IN_HOOK,
		}).then((served) => {
			isStarted = true;
			return served;
		});
		await Bun.sleep(1_500);
		expect(isStarted).toBe(false);
		expect(await portAnswers(first.port)).toBe(true);
		run.resolve();
		expect((await second).pid).not.toBe(first.pid);
		await Versions.stop(at, "all");
	}, 60_000);

	test("V7-2, V7-4: a server that ends at load fails with its error quoted; its log is named by its short commit", async () => {
		const { worktree, at } = project("crash", "crash");
		await Versions.pinOriginal(at, "main");
		const version = added(at, worktree);
		const ended = await Versions.serve(at, version.name, {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		}).catch((error: VersionRefused) => error);
		expect(ended).toBeInstanceOf(VersionServerEnded);
		const log = Versions.serverLogOf(at.records, version);
		expect(log).toEndWith(`${version.commit.slice(0, 7)}.log`);
		expect((ended as VersionServerEnded).message).toBe(
			`${version.name} not ready: its server ended before it answered: fake server: cannot load graph agent_js; its log: ${log}`,
		);
		expect(existsSync(log)).toBe(true);
		// its code's own end: never started again
		expect(startsOf(at)).toBe(1);
		expect((ended as VersionServerEnded).nextBefore("gbench try v1")).toEqual([
			"fix the code its log names and commit, then:",
			"gbench try v1",
		]);
	}, 60_000);

	test("a server that ends at start reading langgraph's own address file is started once more, unsaid; a second end stops, and is not the code's", async () => {
		const once = project("race-once", "address-race-once");
		added(once.at, once.worktree);
		const said: string[] = [];
		const served = await Versions.serve(
			{ ...once.at, say: (line: string) => said.push(line) },
			"v1",
			{ hook: STAND_IN_HOOK, readyLimitS: 30 },
		);
		expect(served.reused).toBe(false);
		expect(await portAnswers(served.port)).toBe(true);
		expect(startsOf(once.at)).toBe(2);
		expect(said.join("\n")).not.toContain("start");
		await Versions.stop(once.at, "all");

		const twice = project("race", "address-race");
		const version = added(twice.at, twice.worktree);
		const ended = await Versions.serve(twice.at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		}).catch((error: unknown) => error as VersionServerEnded);
		expect(startsOf(twice.at)).toBe(2);
		expect(ended).toBeInstanceOf(VersionServerEnded);
		const refusal = ended as VersionServerEnded;
		expect(refusal.message).toContain(
			"v1 not ready: its server ended twice before",
		);
		expect(refusal.message).toContain("not the version's code");
		expect(refusal.nextBefore("gbench try v1")).toEqual(["gbench try v1"]);
		expect(Versions.named(twice.at, version.name).pid).toBeUndefined();
	}, 60_000);

	test("a server that says a module is missing is not waited for: refused with that line; one that only notes it is", async () => {
		const { worktree, at } = project("module", "module-missing");
		added(at, worktree);
		const startedMs = performance.now();
		const refusal = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 120,
		}).catch((error: VersionRefused) => error as VersionRefused);
		expect(performance.now() - startedMs).toBeLessThan(40_000);
		const { message, next } = refusal as VersionRefused;
		expect(message).toContain(
			"v1 not ready: Error: Cannot find package 'zod' imported from graph.ts; its log: ",
		);
		expect(next[0]).toContain("gbench.json");
		const noting = project("noted", "module-noted");
		added(noting.at, noting.worktree);
		const served = await Versions.serve(noting.at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 60,
		});
		expect(served.reused).toBe(false);
		await Versions.stop(noting.at, "all");
	}, 120_000);

	test("another version takes the worktree over: the one there is stopped first, what its runs left is gone, the folder edited meanwhile changes nothing", async () => {
		const { worktree, at } = project("turns");
		added(at, worktree);
		const codeThere = () =>
			readFileSync(join(replayedIn(at), "graph.ts"), "utf8");
		const second = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		writeFileSync(join(worktree, "graph.ts"), "export const a = 5;\n");
		expect(
			(await Versions.serve(at, "v1", { hook: STAND_IN_HOOK })).reused,
		).toBe(true);
		const left = join(replayedIn(at), ".langgraph_api");
		mkdirSync(left);
		writeFileSync(join(left, "store.json"), "{}");
		// what a dev server adds to a file git holds
		writeFileSync(join(replayedIn(at), ".gitignore"), ".env\n.langgraph_api\n");
		git(worktree, "commit", "-qam", "five");
		added(at, worktree);
		const third = await Versions.serve(at, "v2", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		expect(third.reused).toBe(false);
		expect(codeThere()).toContain("a = 5");
		expect(existsSync(left)).toBe(false);
		expect(await portAnswers(second.port)).toBe(false);
		expect(Versions.named(at, "v1").pid).toBeUndefined();
		// an earlier one again, its commit is enough
		await Versions.serve(at, "v1", { hook: STAND_IN_HOOK, readyLimitS: 30 });
		expect(codeThere()).toContain("a = 2");
		expect(await portAnswers(third.port)).toBe(false);
		await Versions.stop(at, "all");
	}, 60_000);

	test("stop --all ends a superseded server no version records any more: no listener left (GUI-3)", async () => {
		const { worktree, at } = project("superseded");
		await Versions.pinOriginal(at, "main");
		added(at, worktree);
		const old = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		// its record re-pointed while it ran: the version forgets the server, the instance does not
		at.records.versions.serving("v1", { copied: [] });
		const current = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		expect(current.port).not.toBe(old.port);
		const stopped = await Versions.stop(at, "all");
		expect(stopped).toContainEqual({
			name: "v1",
			port: old.port,
			superseded: true,
		});
		expect(await portAnswers(old.port)).toBe(false);
		expect(await portAnswers(current.port)).toBe(false);
	}, 60_000);

	test("IS-1: the instance asked to stop ends its servers by their trees first, and a check after starts none", async () => {
		const { worktree, at } = project("instance-stop");
		await Versions.pinOriginal(at, "main");
		added(at, worktree);
		const served = await Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		const ended = await Versions.endServersForInstanceStop(at.records);
		expect(ended).toEqual([served.pid]);
		expect(await portAnswers(served.port)).toBe(false);
		// a line's check restarting it once the stop is asked would outlive the instance
		const again = Versions.serve(at, "v1", {
			hook: STAND_IN_HOOK,
			readyLimitS: 30,
		});
		await expect(again).rejects.toBeInstanceOf(VersionRefused);
		await expect(again).rejects.toThrow("the bench is stopping");
	}, 60_000);
});

describe("a version whose folder and branch are gone", () => {
	test("its commit is held from git's clean-up: served, its diff read", async () => {
		const { repo, worktree, at } = project("gone");
		const { commit: held } = added(at, worktree);
		git(repo, "worktree", "remove", "--force", worktree);
		git(repo, "branch", "-D", "v1");
		git(repo, "reflog", "expire", "--expire=now", "--all");
		git(repo, "gc", "-q", "--prune=now");
		await Versions.serve(at, "v1", { hook: STAND_IN_HOOK, readyLimitS: 30 });
		expect(readFileSync(join(replayedIn(at), "graph.ts"), "utf8")).toContain(
			"a = 2",
		);
		await Versions.stop(at, "all");
		const [first, counted] = [
			git(repo, "rev-parse", "main"),
			{ path: "graph.ts", added: 2, removed: 1 },
		];
		expect(Versions.changesBetween(repo, first, held)).toEqual([counted]);
		expect(Versions.diffBetween(repo, first, held)).toEqual({
			files: [
				{ ...counted, hunks: expect.stringContaining("+export const b = 3;") },
			],
		});
		// another home's bench, with a version of that name: both are held
		const records = Records.open(repo, {
			home: join(root, "gone", "other-home"),
			clock: () => new Date(),
		});
		opened.push(records);
		const other = join(root, "gone", "other");
		git(repo, "worktree", "add", "-q", "-b", "other", other, held);
		commit(other, { "graph.ts": "export const a = 8;\n" }, "eight");
		expect(added({ records, folder: repo }, other).name).toBe("v1");
		const refs = git(
			repo,
			"for-each-ref",
			"--format=%(objectname)",
			"refs/gbench",
		);
		expect(refs.split("\n")).toEqual(
			expect.arrayContaining([held, git(other, "rev-parse", "HEAD")]),
		);
	}, 60_000);
});
