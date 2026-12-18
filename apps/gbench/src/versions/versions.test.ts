// A version's life with a stand-in server (node-replay §3): gbench.json read, the singular key refused, installed once,
// copies put in then deleted, ready waited on and timed out, stopped with its port free.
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
	test("a subfolder of a worktree names the worktree's root: the project's folder is joined once (FIX4)", () => {
		const { worktree, at } = project("subfolder");
		mkdirSync(join(worktree, "apps", "graph"), { recursive: true });
		const added = Versions.add(at, "v2", {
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
		expect(Versions.add(at, "v2", { worktree, why: "two" }).name).toBe("v2");
		expect(at.records.versions.get("original")?.ref).toBe("HEAD");
		const original = await Versions.pinOriginal(at, "main");
		expect(original.original).toBe(true);
		const v2 = Versions.add(at, "v2", { worktree, why: "two" });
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
		Versions.add(at, "v2", { worktree });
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
		Versions.add(at, "v2", { worktree });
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
});
