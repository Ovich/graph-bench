// What a version is in git (node-replay#D2): its repository's root, its commit, its worktree, its files against the original.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	lstatSync,
	readdirSync,
	readFileSync,
	unlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import type { VersionFileChange, VersionRecord } from "../records";
import { VersionRefused } from "./version-refused";

const GIT_LIMIT_MS = 60_000;

function git(folder: string, ...args: string[]): string | undefined {
	const result = spawnSync("git", ["-C", folder, ...args], {
		encoding: "utf8",
		windowsHide: true,
		timeout: GIT_LIMIT_MS,
	});
	return result.status === 0 ? result.stdout.trim() : undefined;
}

/** The root of the git checkout holding `folder`. */
export function repoRootOf(folder: string): string {
	const root = git(folder, "rev-parse", "--show-toplevel");
	if (!root)
		throw new VersionRefused(
			`${folder} is not in a git repository: a version is code at a commit`,
			["git init"],
		);
	return root;
}

/** The root of the worktree holding `folder` (a subfolder named by `version add` included); the folder when git knows none. */
export function worktreeRootOf(folder: string): string {
	const root = existsSync(folder)
		? git(folder, "rev-parse", "--show-toplevel")
		: undefined;
	return root ? resolve(root) : folder;
}

/** A ref's commit, full. */
export function commitOf(repoRoot: string, ref: string): string {
	const commit = git(repoRoot, "rev-parse", "--verify", `${ref}^{commit}`);
	if (!commit)
		throw new VersionRefused(`no commit ${ref} in ${repoRoot}`, [
			`git -C ${repoRoot} branch --all`,
		]);
	return commit;
}

/** A ref as the commit it names now, with its subject; none when it names none. */
export function refNamed(
	folder: string,
	ref: string,
): { commit: string; subject: string; branch?: string } | undefined {
	const commit = git(folder, "rev-parse", "--verify", `${ref}^{commit}`);
	if (!commit) return undefined;
	const branch =
		ref === "HEAD" ? git(folder, "rev-parse", "--abbrev-ref", "HEAD") : ref;
	return {
		commit,
		subject: git(folder, "log", "-1", "--format=%s", commit) ?? "",
		...(branch && branch !== "HEAD" ? { branch } : {}),
	};
}

/** Whether a folder is a checkout of its own, not only a folder inside one. */
export const isCheckout = (folder: string): boolean =>
	existsSync(join(folder, ".git"));

/** A worktree's checkout: its HEAD commit and its branch, or its commit when detached. */
export function checkoutOf(worktree: string): { commit: string; ref: string } {
	const commit = existsSync(worktree)
		? git(worktree, "rev-parse", "HEAD")
		: undefined;
	if (!commit)
		throw new VersionRefused(`${worktree} is not a git checkout`, [
			"git worktree list",
		]);
	const branch = git(worktree, "rev-parse", "--abbrev-ref", "HEAD");
	return { commit, ref: branch && branch !== "HEAD" ? branch : commit };
}

/** The first line of a worktree's last commit: what the version changes, in its author's words. */
export const subjectOf = (worktree: string): string =>
	git(worktree, "log", "-1", "--format=%s") ?? "";

/** The files of a worktree changed and not committed, those gbench copied in and those a server writes left out. */
export const uncommittedIn = (
	worktree: string,
	copied: readonly string[],
): string[] =>
	(git(worktree, "status", "--porcelain") ?? "")
		.split("\n")
		.map((line) => line.replace(/^\s*\S+\s+/, "").replace(/^"|"$/g, ""))
		.filter(
			(path) =>
				path &&
				!WRITTEN_BY_SERVING.test(path) &&
				!copied.some((each) => path.startsWith(each.replace(/\/$/, ""))),
		);

/** A detached worktree of `commit` at `path` (a pinned original's). */
export function addDetachedWorktree(
	repoRoot: string,
	path: string,
	commit: string,
): void {
	if (existsSync(path)) return;
	if (git(repoRoot, "worktree", "add", "--detach", path, commit) === undefined)
		throw new VersionRefused(
			`git could not make a worktree of ${commit} at ${path}`,
			[`git -C ${repoRoot} worktree prune`],
		);
}

/** Whether git holds `path`, or a file under it. */
export const isHeldByGit = (worktree: string, path: string): boolean =>
	Boolean(git(worktree, "ls-files", "--", path));

/** Two commits name the same code: equal, or one a short form of the other (node-replay FIX8). */
export const isSameCommit = (one: string, other: string): boolean =>
	one.startsWith(other) || other.startsWith(one);

/** What `commit` holds that `original` does not, itself first, then its ancestors, the nearest before the farther. */
export const commitsOver = (
	repoRoot: string,
	commit: string,
	original: string,
): string[] =>
	(git(repoRoot, "rev-list", "--topo-order", commit, `^${original}`) ?? "")
		.split("\n")
		.filter(Boolean);

export function removeWorktree(repoRoot: string, path: string): void {
	unlinkLinksIn(path);
	git(repoRoot, "worktree", "remove", "--force", path);
}

/**
 * Every link under `path` unlinked, never followed: a removal that follows a link or junction (git's on Windows does)
 * deletes what it points to, a `node_modules` shared with the main checkout included.
 */
export function unlinkLinksIn(path: string): void {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (!stat) return;
	if (stat.isSymbolicLink()) {
		unlinkSync(path);
		return;
	}
	if (!stat.isDirectory()) return;
	for (const entry of readdirSync(path)) unlinkLinksIn(join(path, entry));
}

/** The worktree's files against `commit`, its uncommitted changes included. */
export const changesAgainst = (
	worktree: string,
	commit: string,
): VersionFileChange[] => changesOf(git(worktree, "diff", "--numstat", commit));

function changesOf(numstat = ""): VersionFileChange[] {
	return numstat
		.split("\n")
		.filter(Boolean)
		.map((line) => {
			const [added, removed, ...path] = line.split("\t");
			// a binary file counts `-`
			return {
				path: path.join("\t"),
				added: Number(added) || 0,
				removed: Number(removed) || 0,
			};
		});
}

/** What serving a version writes beside its code, the JS CLI's line in `.gitignore` included: no change of its code. */
const WRITTEN_BY_SERVING =
	/(^|\/)(\.gitignore|\.langgraph_api|node_modules|__pycache__|[^/]*\.egg-info)(\/|$)/;

/**
 * A worktree's code in one word, the same for two versions that hold the same: its commit's tree, what is changed over
 * it, and its files git does not know yet, those gbench copied in and those its server writes left out.
 */
export function codeIdOf(
	repoRoot: string,
	{ worktree, commit, copied }: VersionRecord,
): string {
	const hash = createHash("sha256");
	hash.update(git(repoRoot, "rev-parse", `${commit}^{tree}`) ?? commit);
	if (!existsSync(worktree)) return hash.digest("hex");
	hash.update(
		git(worktree, "diff", commit, "--", ":/", ":(exclude,glob)**/.gitignore") ??
			"",
	);
	const unknown = git(worktree, "ls-files", "-o", "--exclude-standard") ?? "";
	for (const path of unknown.split("\n").filter(Boolean))
		if (
			!WRITTEN_BY_SERVING.test(path) &&
			!copied.some((each) => path.startsWith(each.replace(/\/$/, "")))
		)
			hash.update(path).update(readFileSync(join(worktree, path)));
	return hash.digest("hex");
}

/** The longest diff text the page is sent: past it, the files after are named with their counts only. */
const DIFF_TEXT_MAX = 400_000;

/** The worktree's code against `commit` as `git diff` gives it, file by file, its uncommitted changes included. */
export function diffAgainst(
	worktree: string,
	commit: string,
): { files: { path: string; hunks: string }[]; cut: boolean } {
	const text =
		git(worktree, "diff", "--no-color", "--no-ext-diff", commit) ?? "";
	const files: { path: string; hunks: string }[] = [];
	let size = 0;
	let cut = false;
	for (const part of text.split(/^(?=diff --git )/m).filter(Boolean)) {
		const path = /^diff --git a\/.* b\/(.*)$/m.exec(part)?.[1] ?? "";
		const at = part.search(/^@@/m);
		const hunks = at < 0 ? "" : part.slice(at);
		cut ||= size + hunks.length > DIFF_TEXT_MAX;
		files.push({ path, hunks: cut ? "" : hunks });
		size += hunks.length;
	}
	return { files, cut };
}
