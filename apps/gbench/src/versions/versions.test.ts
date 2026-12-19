// A version's life with a stand-in server (node-replay §3): gbench.json read, the singular key refused, installed once,
// copies put in then deleted, ready waited on and timed out, stopped with its port free; a version whose worktree is gone.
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
import { Records } from "../records";
import { VersionRefused, Versions, type VersionsAt } from ".";
import { projectPlaceOf } from "./project-config";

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
	const result = spawnSync(
		"git",
		["-C", folder, "-c", "user.email=t@t", "-c", "user.name=t", ...args],
		{ encoding: "utf8", windowsHide: true },
	);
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
	git(repo, "add", ".");
	git(repo, "commit", "-qm", "one");
	const worktree = join(root, name, "wt-v2");
	git(repo, "worktree", "add", "-q", "-b", "v2", worktree);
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

describe("a worktree as a version", () => {
	test("numbered by the bench, its words its last commit's; a subfolder names its root; the same commit is the same version", async () => {
		const { worktree, at } = project("subfolder");
		mkdirSync(join(worktree, "apps", "graph"), { recursive: true });
		const v2 = await Versions.ofWorktree(at, join(worktree, "apps", "graph"));
		expect(v2).toMatchObject({ name: "v2", why: "two", worktree });
		expect(v2.changes).toEqual([{ path: "graph.ts", added: 2, removed: 1 }]);
		// node-replay#D18: no original pinned, the checkout's HEAD is
		expect(at.records.versions.get("original")?.ref).toBe("HEAD");
		expect((await Versions.ofWorktree(at, worktree)).name).toBe("v2");
	});

	test("files not committed, the very code of another, no checkout: refused, none made", async () => {
		const { repo, worktree, at } = project("refused");
		await Versions.ofWorktree(at, worktree);
		// what its replays are of is its code, whatever is written there since
		Versions.holdCode(at, "v2");
		writeFileSync(join(worktree, "graph.ts"), "export const a = 9;\n");
		writeFileSync(join(worktree, "new-node.ts"), "export const n = 1;\n");
		const whyOf = (folder: string) =>
			Versions.ofWorktree(at, folder).then(
				() => "made",
				(error: VersionRefused) => error.message,
			);
		expect(await whyOf(worktree)).toContain("2 files not committed in ");
		const same = join(root, "refused", "same");
		git(repo, "worktree", "add", "-q", "-b", "same", same, "v2");
		writeFileSync(join(same, "notes.txt"), "a\n");
		git(same, "add", ".");
		git(same, "commit", "-qm", "a file");
		git(same, "rm", "-q", "notes.txt");
		git(same, "commit", "-qm", "and back");
		expect(await whyOf(same)).toContain("holds the very code of v2");
		expect(await whyOf(join(root, "refused", "nowhere"))).toContain(
			"is not a git checkout",
		);
		expect(
			at.records.versions
				.list()
				.map(({ name }) => name)
				.sort(),
		).toEqual(["original", "v2"]);
	});
});

describe("a version's server", () => {
	test("installed once, copies in while up, stopped with its port free and copies gone", async () => {
		const { worktree, at } = project("life");
		const original = await Versions.pinOriginal(at, "main");
		expect(original.original).toBe(true);
		await Versions.ofWorktree(at, worktree);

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
		git(repo, "commit", "-qam", "two");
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
		git(repo, "commit", "-qam", "two");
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
		git(worktree, "add", ".");
		git(worktree, "commit", "-qm", "locked");
		await Versions.pinOriginal(at, "main");
		await Versions.ofWorktree(at, worktree);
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
		await Versions.ofWorktree(at, worktree);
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
		await Versions.ofWorktree(at, worktree);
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

	test("its worktree committed to again is the next version: the old server is stopped first, its port free (GUI-3)", async () => {
		const { worktree, at } = project("repoint-stops");
		await Versions.pinOriginal(at, "main");
		await Versions.ofWorktree(at, worktree);
		const old = await Versions.serve(at, "v2", { readyLimitS: 30 });
		writeFileSync(join(worktree, "graph.ts"), "export const a = 5;\n");
		git(worktree, "commit", "-qam", "five");
		const next = await Versions.ofWorktree(at, worktree);
		expect(next).toMatchObject({ name: "v3", why: "five" });
		expect(await portAnswers(old.port)).toBe(false);
		expect(Versions.named(at, "v2").pid).toBeUndefined();
		const fresh = await Versions.serve(at, "v3", { readyLimitS: 30 });
		expect(fresh.reused).toBe(false);
		await Versions.stop(at, "all");
		expect(await portAnswers(fresh.port)).toBe(false);
	}, 60_000);

	test("stop --all ends a superseded server no version records any more: no listener left (GUI-3)", async () => {
		const { worktree, at } = project("superseded");
		await Versions.pinOriginal(at, "main");
		await Versions.ofWorktree(at, worktree);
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

describe("the version a version was built on", () => {
	test("the nearest of its ancestors that is one, as git shows it; none over the original", async () => {
		const { repo, worktree, at } = project("steps");
		const built = async (name: string, from: string, line: string) => {
			const folder = join(root, "steps", name);
			git(repo, "worktree", "add", "-q", "-b", name, folder, from);
			writeFileSync(join(folder, "graph.ts"), line);
			git(folder, "commit", "-qam", name);
			await Bun.sleep(2);
			return (await Versions.ofWorktree(at, folder)).name;
		};
		const parentOf = (name: string) => Versions.parentOf(at, name);
		await Versions.ofWorktree(at, worktree);
		expect(await built("b3", "v2", "export const a = 3;\n")).toBe("v3");
		// from main though others were made since
		expect(await built("b4", "main", "export const a = 4;\n")).toBe("v4");
		expect(await built("b5", "b3", "export const a = 5;\n")).toBe("v5");
		expect(["original", "v2", "v3", "v4", "v5"].map(parentOf)).toEqual([
			undefined,
			undefined,
			"v2",
			undefined,
			"v3",
		]);
		// a worktree that is gone is still an ancestor, by its commit
		git(repo, "worktree", "remove", "--force", join(root, "steps", "b3"));
		expect(parentOf("v5")).toBe("v3");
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

	test("edited before its first sample it is the new code; after it, refused: committed, it is the next version", async () => {
		const { worktree, at } = project("code");
		await Versions.ofWorktree(at, worktree);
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
				"holds other code than its replays are of",
			);
			if (held === undefined) rmSync(path);
			else writeFileSync(path, held);
		}
		Versions.holdCode(at, "v2");
		// committed without a new name, it is other code too
		writeFileSync(join(worktree, "graph.ts"), "export const a = 9;\n");
		git(worktree, "commit", "-qam", "nine");
		expect(() => Versions.holdCode(at, "v2")).toThrow(VersionRefused);
	});

	test("the next version in the same worktree: the one before keeps its samples and is offered and served no more", async () => {
		const { worktree, at } = project("taken");
		await Versions.ofWorktree(at, worktree);
		const { port } = await Versions.serve(at, "v2");
		Versions.holdCode(at, "v2");
		sampled(at, "v2");
		writeFileSync(join(worktree, "graph.ts"), "export const a = 3;\n");
		git(worktree, "commit", "-qam", "three");
		await Bun.sleep(5);
		await Versions.ofWorktree(at, worktree);
		expect(await portAnswers(port)).toBe(false);
		expect(Versions.present(at.records).map((each) => each.name)).toEqual([
			"original",
			"v3",
		]);
		expect(() => Versions.holdCode(at, "v2")).toThrow(VersionRefused);
		// never served under its old name, a scratch replay included
		await expect(Versions.serve(at, "v2")).rejects.toThrow(
			"a later version's code",
		);
		expect((await Versions.serve(at, "v3")).installed).toBe(false);
	}, 60_000);
});

describe("a version whose worktree is gone (FIX5 NEW-6)", () => {
	test("said missing, never offered, refused when served", async () => {
		const { repo, worktree, at } = project("missing");
		await Versions.pinOriginal(at, "main");
		await Versions.ofWorktree(at, worktree);
		const kept = join(root, "missing", "wt-v3");
		git(repo, "worktree", "add", "-q", "-b", "v3", kept);
		writeFileSync(join(kept, "graph.ts"), "export const a = 3;\n");
		git(kept, "commit", "-qam", "three");
		await Versions.ofWorktree(at, kept);
		git(repo, "worktree", "remove", "--force", worktree);
		expect(
			Versions.servings(at.records).find((each) => each.name === "v2")?.state,
		).toBe("missing");
		expect(Versions.present(at.records).map((each) => each.name)).toEqual([
			"original",
			"v3",
		]);
		await expect(Versions.serve(at, "v2")).rejects.toThrow("v2 is missing");
	}, 60_000);
});
