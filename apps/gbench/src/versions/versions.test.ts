// A version's life with a stand-in server (node-replay §3): gbench.json read, the singular key refused, installed once,
// copies put in then deleted, ready waited on and timed out, stopped with its port free; a version whose worktree is gone.
import { Database } from "bun:sqlite";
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
import type { VerbContext } from "../lib/verb-handler";
import { Records } from "../records";
import { VersionRefused, Versions, type VersionsAt, versionVerb } from ".";

const root = mkdtempSync(join(tmpdir(), "gbench-versions-"));
const fixtures = join(import.meta.dir, "fixtures").replaceAll("\\", "/");
const bun = process.execPath.replaceAll("\\", "/");
const opened: ReturnType<typeof Records.open>[] = [];

afterAll(async () => {
	for (const records of opened) {
		await Versions.stop({ records, folder: "" }, "all").catch(() => {});
		records.close();
	}
	rmSync(root, { recursive: true, force: true });
});

function git(folder: string, ...args: string[]) {
	const result = spawnSync("git", ["-C", folder, ...args], {
		encoding: "utf8",
		windowsHide: true,
	});
	if (result.status !== 0) throw new Error(result.stderr);
	return result.stdout.trim();
}

/** A repository with gbench.json, a gitignored `.env` and fixtures folder, and a worktree `v2` changing one file. */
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
	git(repo, "-c", "user.email=t@t", "-c", "user.name=t", "add", ".");
	git(
		repo,
		"-c",
		"user.email=t@t",
		"-c",
		"user.name=t",
		"commit",
		"-qm",
		"one",
	);
	const worktree = join(root, name, "wt-v2");
	git(repo, "worktree", "add", "-q", "-b", "v2", worktree);
	writeFileSync(
		join(worktree, "graph.ts"),
		"export const a = 2;\nexport const b = 3;\n",
	);
	const records = Records.open(repo, {
		home: join(root, name, "home"),
		clock: () => new Date(),
	});
	opened.push(records);
	return { repo, worktree, at: { records, folder: repo } as VersionsAt };
}

function portAnswers(port: number): Promise<boolean> {
	return new Promise((resolve) => {
		const socket = connect({ port, host: "localhost" });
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
		expect(Versions.projectPlace(repo).config.versions.copy).toEqual([
			".env",
			"fixtures/",
		]);
		writeFileSync(
			join(repo, "gbench.json"),
			JSON.stringify({ version: { serve: "x {port}" } }),
		);
		const refusal = (() => {
			try {
				Versions.projectPlace(repo);
			} catch (error) {
				return error as VersionRefused;
			}
		})();
		expect(refusal).toBeInstanceOf(VersionRefused);
		expect(refusal?.message).toContain('the key is "versions"');
		expect(refusal?.next[0]).toContain('rename "version" to "versions"');
	});
});

describe("version add", () => {
	test("a subfolder of a worktree names the worktree's root: the project's folder is joined once (FIX4)", async () => {
		const { worktree, at } = project("subfolder");
		mkdirSync(join(worktree, "apps", "graph"), { recursive: true });
		const added = await Versions.add(at, "v2", {
			worktree: join(worktree, "apps", "graph"),
		});
		expect(added.worktree).toBe(worktree);
		expect(added.changes).toEqual([{ path: "graph.ts", added: 2, removed: 1 }]);
	});
});

describe("a version's server", () => {
	test("installed once, copies in while up, stopped with its port free and copies gone", async () => {
		const { worktree, at } = project("life");
		// node-replay#D18: no original pinned, the checkout's HEAD is
		expect((await Versions.add(at, "v2", { worktree, why: "two" })).name).toBe(
			"v2",
		);
		expect(at.records.versions.get("original")?.ref).toBe("HEAD");
		const original = await Versions.pinOriginal(at, "main");
		expect(original.original).toBe(true);
		const v2 = await Versions.add(at, "v2", { worktree, why: "two" });
		expect(v2.changes).toEqual([{ path: "graph.ts", added: 2, removed: 1 }]);

		const first = await Versions.serve(at, "v2", { readyLimitS: 30 });
		expect(first.installed).toBe(true);
		expect(first.url).toBe(`http://localhost:${first.port}`);
		expect(first.port).not.toBe(2024);
		expect((await fetch(`${first.url}/ok`)).ok).toBe(true);
		expect(readFileSync(join(worktree, ".env"), "utf8")).toBe(
			"SECRET=never-read\n",
		);
		expect(existsSync(join(worktree, "fixtures", "case.json"))).toBe(true);
		const again = await Versions.serve(at, "v2");
		expect(again).toMatchObject({ reused: true, port: first.port });

		await Versions.stop(at, "v2");
		expect(await portAnswers(first.port)).toBe(false);
		expect(existsSync(join(worktree, ".env"))).toBe(false);
		expect(existsSync(join(worktree, "fixtures"))).toBe(false);

		const second = await Versions.serve(at, "v2", { readyLimitS: 30 });
		expect(second.installed).toBe(false);
		expect(readFileSync(join(worktree, "installs.txt"), "utf8")).toBe(
			"installed\n",
		);
		await Versions.stop(at, "all");
		expect(await portAnswers(second.port)).toBe(false);
	}, 60_000);

	test("the original pinned again at another commit is installed again in its new worktree (SH-MJ1)", async () => {
		const { repo, at } = project("repin");
		await Versions.pinOriginal(at, "main");
		expect(
			(await Versions.serve(at, "original", { readyLimitS: 30 })).installed,
		).toBe(true);
		writeFileSync(join(repo, "graph.ts"), "export const a = 3;\n");
		git(
			repo,
			"-c",
			"user.email=t@t",
			"-c",
			"user.name=t",
			"commit",
			"-qam",
			"two",
		);
		const repinned = await Versions.pinOriginal(at, "main");
		expect(repinned.installedLock).toBeUndefined();
		const served = await Versions.serve(at, "original", { readyLimitS: 30 });
		expect(served.installed).toBe(true);
		expect(existsSync(join(repinned.worktree, "installs.txt"))).toBe(true);
		await Versions.stop(at, "all");
	}, 60_000);

	test("pinned again, the old worktree is removed without following a junction in it: what it points to is kept", async () => {
		const { repo, at } = project("junction");
		const held = await Versions.pinOriginal(at, "main");
		const outside = join(root, "junction", "shared-modules");
		mkdirSync(outside, { recursive: true });
		writeFileSync(join(outside, "keep.txt"), "shared\n");
		symlinkSync(outside, join(held.worktree, "node_modules"), "junction");
		writeFileSync(join(repo, "graph.ts"), "export const a = 4;\n");
		git(
			repo,
			"-c",
			"user.email=t@t",
			"-c",
			"user.name=t",
			"commit",
			"-qam",
			"two",
		);
		await Versions.pinOriginal(at, "main");
		expect(existsSync(held.worktree)).toBe(false);
		expect(readFileSync(join(outside, "keep.txt"), "utf8")).toBe("shared\n");
	}, 60_000);

	test("its log holds what the server printed, stdout and stderr, through the shell (FIX2)", async () => {
		const { at } = project("logged");
		await Versions.pinOriginal(at, "main");
		await Versions.serve(at, "original", { readyLimitS: 30 });
		const log = Versions.named(at, "original").log ?? "";
		const printed = readFileSync(log, "utf8");
		expect(printed).toContain("fake server on ");
		expect(printed).toContain("fake server: a line on stderr");
		await Versions.stop(at, "all");
	}, 60_000);

	test("a worktree re-created at the same path, its lockfile the same, is installed again (FIX2)", async () => {
		const { worktree, at } = project("recreated");
		writeFileSync(join(worktree, "yarn.lock"), "# lock\n");
		await Versions.pinOriginal(at, "main");
		await Versions.add(at, "v2", { worktree });
		expect(
			(await Versions.serve(at, "v2", { readyLimitS: 30 })).installed,
		).toBe(true);
		await Versions.stop(at, "v2");
		expect(
			(await Versions.serve(at, "v2", { readyLimitS: 30 })).installed,
		).toBe(false);
		await Versions.stop(at, "v2");
		rmSync(join(worktree, "node_modules"), { recursive: true, force: true });
		expect(
			(await Versions.serve(at, "v2", { readyLimitS: 30 })).installed,
		).toBe(true);
		await Versions.stop(at, "all");
	}, 60_000);

	test("not ready in time: refused with its log, its process stopped, its port free", async () => {
		const { worktree, at } = project("never", "never-ready");
		await Versions.pinOriginal(at, "main");
		await Versions.add(at, "v2", { worktree });
		const refusal = await Versions.serve(at, "v2", { readyLimitS: 2 }).catch(
			(error: VersionRefused) => error,
		);
		expect(refusal).toBeInstanceOf(VersionRefused);
		expect((refusal as VersionRefused).message).toMatch(
			/v2 not ready: .*its log: .*v2\.log/,
		);
		const stopped = Versions.named(at, "v2");
		expect(stopped.pid).toBeUndefined();
		expect(existsSync(join(worktree, ".env"))).toBe(false);
	}, 60_000);

	test("a version starting moves the starting mark when it starts and when it is done, and reads starting meanwhile (GP1 GUI-13)", async () => {
		const { worktree, at } = project("starting", "never-ready");
		await Versions.pinOriginal(at, "main");
		await Versions.add(at, "v2", { worktree });
		const before = Versions.startingMark();
		const serving = Versions.serve(at, "v2", { readyLimitS: 2 }).catch(
			() => "refused",
		);
		// its turn to serve comes first: another checkout may be serving it
		await Bun.sleep(200);
		expect(Versions.startingMark()).toBe(before + 1);
		const starting = Versions.servings(at.records).find(
			(each) => each.name === "v2",
		);
		expect(starting?.state).toBe("starting");
		expect(starting?.since).toBeDefined();
		expect(await serving).toBe("refused");
		expect(Versions.startingMark()).toBe(before + 2);
	}, 60_000);

	test("re-pointed to another commit: its old server is stopped first, its port free (GUI-3)", async () => {
		const { worktree, at } = project("repoint-stops");
		await Versions.pinOriginal(at, "main");
		await Versions.add(at, "v2", { worktree });
		const old = await Versions.serve(at, "v2", { readyLimitS: 30 });
		git(
			worktree,
			"-c",
			"user.email=t@t",
			"-c",
			"user.name=t",
			"commit",
			"-qam",
			"two",
		);
		await Versions.add(at, "v2", { worktree });
		expect(await portAnswers(old.port)).toBe(false);
		expect(Versions.named(at, "v2").pid).toBeUndefined();
		const fresh = await Versions.serve(at, "v2", { readyLimitS: 30 });
		expect(fresh.reused).toBe(false);
		await Versions.stop(at, "all");
		expect(await portAnswers(fresh.port)).toBe(false);
	}, 60_000);

	test("stop --all ends a superseded server no version records any more: no listener left (GUI-3)", async () => {
		const { worktree, at } = project("superseded");
		await Versions.pinOriginal(at, "main");
		await Versions.add(at, "v2", { worktree });
		const old = await Versions.serve(at, "v2", { readyLimitS: 30 });
		// its record re-pointed while it ran: the version forgets the server, the instance does not
		at.records.versions.serving("v2", { copied: [] });
		const current = await Versions.serve(at, "v2", { readyLimitS: 30 });
		expect(current.port).not.toBe(old.port);
		const stopped = await Versions.stop(at, "all");
		expect(stopped).toContainEqual({
			name: "v2",
			port: old.port,
			superseded: true,
		});
		expect(await portAnswers(old.port)).toBe(false);
		expect(await portAnswers(current.port)).toBe(false);
	}, 60_000);
});

describe("a version against the one it was branched from", () => {
	const commit = (folder: string, message: string) =>
		git(
			folder,
			"-c",
			"user.email=t@t",
			"-c",
			"user.name=t",
			"commit",
			"-qam",
			message,
		);

	test("versions of one size against the original say what each changes; the same code is said plainly", async () => {
		const { repo, worktree, at } = project("steps");
		let added = 0;
		const context = {
			records: at.records,
			folder: repo,
			clock: () => new Date(),
			authHeader: undefined,
		} as VerbContext<Records>;
		const add = async (name: string, folder: string) => {
			await Versions.add(at, name, { worktree: folder });
			// added a second apart, as a person does
			const raw = new Database(
				join(at.records.project.recordsFolder, "records.sqlite"),
			);
			raw.run("UPDATE versions SET added = ? WHERE name = ?", [
				`2026-12-19T10:00:0${added++}Z`,
				name,
			]);
			raw.close();
		};
		const other = (name: string, line: string | undefined, from = "v2") => {
			const folder = join(root, "steps", name);
			git(repo, "worktree", "add", "-q", "-b", name, folder, from);
			if (line) {
				writeFileSync(join(folder, "graph.ts"), line);
				commit(folder, name);
			}
			return folder;
		};
		await Versions.pinOriginal(at, "main");
		commit(worktree, "two");
		await add("v2", worktree);
		await add("v3", other("v3", "export const a = 2;\nexport const b = 4;\n"));
		await add("v4", other("v4", undefined));
		const same = join(root, "steps", "v5");
		git(repo, "worktree", "add", "-q", "--detach", same, "main");
		await add("v5", same);
		const listed = async () =>
			(
				await versionVerb(context, {
					verb: "version",
					args: ["list"],
					flags: {},
					folder: repo,
				})
			).text;
		const text = await listed();
		expect(text.match(/ 1 file \+2 −1 ·/g)).toHaveLength(3);
		expect(text).toContain("  vs original: 1 file +2 −1 (graph.ts)");
		expect(text).toContain("  vs v2, its parent: 1 file +1 −1 (graph.ts)");
		expect(text).toMatch(/v4 · .*\n {2}the same code as v2/);
		expect(text).toMatch(/v5 · .*\n {2}the same code as original/);
		// a change not committed, or in a file git does not know, is code too
		writeFileSync(join(same, "new-node.ts"), "export const n = 1;\n");
		const changed = await listed();
		expect(changed).not.toContain("the same code as original");
		// nothing of its own over the original: git shows no parent
		expect(changed).toContain(
			"  vs v4, added before it: 1 file +1 −2 (graph.ts)",
		);
		// branched from v3 though v5 was added last, then changed without a commit
		const sixth = other(
			"v6",
			"export const a = 2;\nexport const b = 5;\n",
			"v3",
		);
		await add("v6", sixth);
		writeFileSync(
			join(sixth, "graph.ts"),
			"export const a = 9;\nexport const b = 5;\n",
		);
		expect(await listed()).toContain(
			"  vs v3, its parent: 1 file +2 −2 (graph.ts)",
		);
		// at v6's very commit, changed only in its worktree: v6 is its parent, and it is not v6's
		const seventh = other("v7", undefined, "v6");
		writeFileSync(join(seventh, "graph.ts"), "export const a = 2;\n");
		await add("v7", seventh);
		const last = await listed();
		expect(last).toContain("  vs v6, its parent: 1 file +0 −1 (graph.ts)");
		expect(last).toContain("  vs v3, its parent: 1 file +2 −2 (graph.ts)");
		// a worktree that is gone is compared by its commit
		git(repo, "worktree", "remove", "--force", join(root, "steps", "v3"));
		expect(await listed()).toContain(
			"  vs v2, its parent: 1 file +1 −1 (graph.ts)",
		);
	}, 60_000);
});

describe("the code a version's samples are of", () => {
	const sampled = (at: VersionsAt, version: string) =>
		at.records.samples.add({
			id: `exp:1/c1/${version}/1`,
			caseName: "c1",
			version,
			commit: at.records.versions.get(version)?.commit ?? "",
			nodes: [],
			sources: {},
			calls: [],
			cost: 0,
			cache: { read: 0, write: 0 },
			ms: 1,
		});

	test("edited before its first sample it is the new code; after it, refused with the line that adds a version", async () => {
		const { worktree, at } = project("code");
		await Versions.add(at, "v2", { worktree });
		Versions.holdCode(at, "v2");
		writeFileSync(join(worktree, "graph.ts"), "export const a = 7;\n");
		Versions.holdCode(at, "v2");
		sampled(at, "v2");
		Versions.holdCode(at, "v2");
		// what serving it writes is no change of its code
		writeFileSync(
			join(worktree, ".gitignore"),
			".env\nfixtures/\ninstalls.txt\n# LangGraph API\n.langgraph_api\n",
		);
		mkdirSync(join(worktree, ".langgraph_api"));
		writeFileSync(join(worktree, ".langgraph_api", "ops.json"), "{}");
		Versions.holdCode(at, "v2");
		for (const [file, text] of [
			["graph.ts", "export const a = 8;\n"],
			["prompt.md", "Be brief.\n"],
		] as const) {
			const path = join(worktree, file);
			const held = existsSync(path) ? readFileSync(path, "utf8") : undefined;
			writeFileSync(path, text);
			expect(() => Versions.holdCode(at, "v2")).toThrow(
				"holds other code than its samples",
			);
			if (held === undefined) rmSync(path);
			else writeFileSync(path, held);
		}
		Versions.holdCode(at, "v2");
		// committed without a new name, it is other code too
		writeFileSync(join(worktree, "graph.ts"), "export const a = 9;\n");
		git(
			worktree,
			"-c",
			"user.email=t@t",
			"-c",
			"user.name=t",
			"commit",
			"-qam",
			"nine",
		);
		expect(() => Versions.holdCode(at, "v2")).toThrow(VersionRefused);
	});

	test("the next version in the same worktree: the one before keeps its samples and is offered and served no more", async () => {
		const { worktree, at } = project("taken");
		await Versions.add(at, "v2", { worktree });
		const { port } = await Versions.serve(at, "v2");
		Versions.holdCode(at, "v2");
		sampled(at, "v2");
		expect(Versions.sameCodeAs(at, "v2", ["original"])).toBeUndefined();
		writeFileSync(join(worktree, "graph.ts"), "export const a = 3;\n");
		await Bun.sleep(5);
		await Versions.add(at, "v3", { worktree });
		expect(await portAnswers(port)).toBe(false);
		expect(Versions.present(at.records).map((each) => each.name)).toEqual([
			"original",
			"v3",
		]);
		expect(Versions.sameCodeAs(at, "v3", ["original", "v2"])).toBeUndefined();
		expect(() => Versions.holdCode(at, "v2")).toThrow(VersionRefused);
		// never served under its old name, a scratch replay included
		await expect(Versions.serve(at, "v2")).rejects.toThrow(
			"a later version's code",
		);
		expect((await Versions.serve(at, "v3")).installed).toBe(false);
	}, 60_000);
});

describe("a version whose worktree is gone (FIX5 NEW-6)", () => {
	test("listed missing, never offered, refused when served with rm as next; rm drops it and never deletes a worktree gbench did not make", async () => {
		const { repo, worktree, at } = project("missing");
		await Versions.pinOriginal(at, "main");
		await Versions.add(at, "v2", { worktree });
		const kept = join(root, "missing", "wt-v3");
		git(repo, "worktree", "add", "-q", "-b", "v3", kept);
		await Versions.add(at, "v3", { worktree: kept });
		git(repo, "worktree", "remove", "--force", worktree);

		const context = {
			folder: repo,
			clock: () => new Date(),
			authHeader: undefined,
			records: at.records,
		} as VerbContext<Records>;
		const version = (...args: string[]) =>
			versionVerb(context, { verb: "version", args, flags: {}, folder: repo });

		expect(
			Versions.servings(at.records).find((each) => each.name === "v2")?.state,
		).toBe("missing");
		expect(Versions.present(at.records).map((each) => each.name)).toEqual([
			"original",
			"v3",
		]);
		const listed = await version("list");
		expect(listed.text).toContain("v2 · ");
		expect(listed.text).toContain("missing: its worktree is gone");
		expect(listed.next).toContain("gbench version rm v2");

		const refusal = await Versions.serve(at, "v2").catch(
			(error: VersionRefused) => error,
		);
		expect(refusal).toBeInstanceOf(VersionRefused);
		expect((refusal as VersionRefused).message).toContain("v2 is missing");
		expect((refusal as VersionRefused).next[0]).toBe("gbench version rm v2");

		expect((await version("rm", "v2")).exit).toBe(0);
		expect(at.records.versions.get("v2")).toBeUndefined();
		await version("rm", "v3");
		expect(existsSync(kept)).toBe(true);
		const original = Versions.named(at, "original");
		await version("rm", "original");
		expect(existsSync(original.worktree)).toBe(false);
		expect((await version("rm", "v9")).exit).not.toBe(0);
	}, 60_000);
});

describe("a version re-pointed (FIX8)", () => {
	test("add on a name at another commit says its earlier samples are not compared; next: a fresh round", async () => {
		const { repo, worktree, at } = project("repoint");
		await Versions.pinOriginal(at, "main");
		const context = {
			folder: repo,
			clock: () => new Date(),
			authHeader: undefined,
			records: at.records,
		} as VerbContext<Records>;
		const add = () =>
			versionVerb(context, {
				verb: "version",
				args: ["add", "v2"],
				flags: { worktree, for: "30" },
				folder: repo,
			});
		const first = await add();
		expect(first.text).not.toContain("now points at");
		const old = at.records.versions.get("v2")?.commit ?? "";
		git(
			worktree,
			"-c",
			"user.email=t@t",
			"-c",
			"user.name=t",
			"commit",
			"-qam",
			"two",
		);
		const again = await add();
		const now = at.records.versions.get("v2")?.commit ?? "";
		expect(now).not.toBe(old);
		expect(again.text).toContain(
			`v2 now points at ${now.slice(0, 7)}: its samples of ${old.slice(0, 7)} stay in the records and are not compared`,
		);
		expect(again.next[0]).toBe("gbench resend --help");
		await Versions.stop(at, "all");
	}, 60_000);
});
