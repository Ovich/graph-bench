// What a version is in git: its commit, held by a ref of the bench's own, the worktree of the bench it is replayed from, its
// files against the original's.

import {
	existsSync,
	lstatSync,
	readdirSync,
	rmSync,
	unlinkSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import type { VersionDiff } from "@graph-bench/contracts";
import { quotedWord } from "../lib/command-lines";
import { git } from "../lib/git";
import { VersionRefused } from "./version-refused";

function ran(folder: string, ...args: string[]) {
	const { isDone, output, refusal } = git(folder, ...args);
	return { isDone, said: isDone ? output.trim() : refusal };
}

function gitOutput(folder: string, ...args: string[]): string | undefined {
	const { isDone, said } = ran(folder, ...args);
	return isDone ? said : undefined;
}

/** What git said of full commit ids, by repository and question: they name the same content for ever, a git process
 * costs (under load, a verb's ten of them were seconds). */
const saidOfCommits = new Map<string, string>();
const SAID_OF_COMMITS_MOST = 2_000;
const FULL_COMMIT = /^[0-9a-f]{40}$/;

/** `git` asked of `commits`: kept when each is a full id, asked again when one is a ref, which may move. */
function gitOfCommits(
	commits: readonly string[],
	folder: string,
	...args: string[]
): string | undefined {
	if (!commits.every((commit) => FULL_COMMIT.test(commit)))
		return gitOutput(folder, ...args);
	const key = [folder, ...args].join("\0");
	const held = saidOfCommits.get(key);
	if (held !== undefined) return held;
	const said = gitOutput(folder, ...args);
	if (said === undefined) return said;
	if (saidOfCommits.size >= SAID_OF_COMMITS_MOST) saidOfCommits.clear();
	saidOfCommits.set(key, said);
	return said;
}

/** A JSON file of `folder` as `commit` holds it; none when it holds none, or no JSON. */
export function jsonAt(folder: string, commit: string, file: string): unknown {
	const held = gitOfCommits([commit], folder, "show", `${commit}:./${file}`);
	try {
		return held === undefined ? undefined : JSON.parse(held);
	} catch {
		return undefined;
	}
}

/** Each folder's checkout root as git said it: a found one stays, a git process costs. */
const rootsOf = new Map<string, string>();

export function toplevelOf(folder: string): string | undefined {
	const held = rootsOf.get(folder);
	if (held) return held;
	const root = gitOutput(folder, "rev-parse", "--show-toplevel");
	if (root) rootsOf.set(folder, root);
	return root;
}

/** The root of the git checkout holding `folder`. */
export function repoRootOf(folder: string): string {
	const root = toplevelOf(folder);
	if (!root)
		throw new VersionRefused(
			`${folder} is not in a git repository: a version is code at a commit`,
			["git init"],
		);
	return root;
}

/** The root of the worktree holding `folder` (a subfolder named by `version add` included); the folder when git knows none. */
export function worktreeRootOf(folder: string): string {
	const root = existsSync(folder) ? toplevelOf(folder) : undefined;
	return root ? resolve(root) : folder;
}

/** A ref's commit, full. */
export function commitOf(repoRoot: string, ref: string): string {
	const commit = gitOfCommits(
		[ref],
		repoRoot,
		"rev-parse",
		"--verify",
		`${ref}^{commit}`,
	);
	if (!commit)
		throw new VersionRefused(`no commit ${ref} in ${repoRoot}`, [
			`git -C ${pathWord(repoRoot)} branch --all`,
		]);
	return commit;
}

/** A ref as the commit it names now, with its subject; none when it names none. */
export function refNamed(
	folder: string,
	ref: string,
): { commit: string; subject: string; branch?: string } | undefined {
	if (ref === "HEAD") {
		const { commit, ref: branch } = headOf(folder) ?? {};
		return commit
			? {
					commit,
					subject: subjectOf(folder, commit),
					...(branch !== commit ? { branch } : {}),
				}
			: undefined;
	}
	const commit = gitOfCommits(
		[ref],
		folder,
		"rev-parse",
		"--verify",
		`${ref}^{commit}`,
	);
	return commit
		? { commit, subject: subjectOf(folder, commit), branch: ref }
		: undefined;
}

/** Whether a folder is a checkout of its own, not only a folder inside one. */
export const isCheckout = (folder: string): boolean =>
	existsSync(join(folder, ".git"));

/** A worktree's checkout: its HEAD commit and its branch, or its commit when detached. */
export function checkoutOf(worktree: string): { commit: string; ref: string } {
	const checkout = existsSync(worktree) ? headOf(worktree) : undefined;
	if (!checkout)
		throw new VersionRefused(`${worktree} is not a git checkout`, [
			"git worktree list",
		]);
	return checkout;
}

/** HEAD's commit and its branch, or its commit when detached, by one git process; none with no commit. */
function headOf(folder: string): { commit: string; ref: string } | undefined {
	const [commit, branch] = (
		gitOutput(folder, "rev-parse", "HEAD", "--abbrev-ref", "HEAD") ?? ""
	).split(/\r?\n/);
	if (!commit) return undefined;
	return { commit, ref: branch && branch !== "HEAD" ? branch : commit };
}

/** A commit's first line: what the version changes, in its author's words. */
export const subjectOf = (repoRoot: string, commit: string): string =>
	gitOfCommits([commit], repoRoot, "log", "-1", "--format=%s", commit) ?? "";

/** The files of a worktree changed and not committed, those a server writes left out. */
export const uncommittedIn = (worktree: string): string[] =>
	(gitOutput(worktree, "status", "--porcelain") ?? "")
		.split("\n")
		.map((line) => line.replace(/^\s*\S+\s+/, "").replace(/^"|"$/g, ""))
		.filter((path) => path && !WRITTEN_BY_SERVING.test(path));

/** How often a switch is tried: a server just stopped may hold a file a moment longer. */
const SWITCH_TRIES = 5;
const SWITCH_PAUSE_MS = 500;

/** The bench's own worktree at `path` holding `commit`, made where it is not there; what was changed in it goes. */
export async function placeCommit(
	repoRoot: string,
	path: string,
	commit: string,
): Promise<void> {
	let said = "";
	for (let tries = 0; tries < SWITCH_TRIES; tries++) {
		if (tries) await Bun.sleep(SWITCH_PAUSE_MS);
		const done = existsSync(path)
			? ran(path, "checkout", "--quiet", "--force", "--detach", commit)
			: ran(repoRoot, "worktree", "add", "--force", "--detach", path, commit);
		if (done.isDone) return;
		said = done.said;
	}
	throw new VersionRefused(
		`git could not put ${commit.slice(0, 7)} in ${path}: ${said.split("\n").at(-1)}`,
		[`git -C ${pathWord(repoRoot)} worktree remove --force ${pathWord(path)}`],
	);
}

/** A path in a printed git line, quoted as the shells need it (T114, R4): a space or a `$` in it never splits the line. */
const pathWord = (path: string): string => quotedWord(path) ?? `'${path}'`;

/** Everything git does not track in a worktree removed, what it ignores too, but folders named as one of `kept` (`node_modules`, wherever a workspace has one): what is left is the commit. */
export function removeUntracked(
	worktree: string,
	kept: readonly string[] = [],
): void {
	const untracked =
		gitOutput(
			worktree,
			"ls-files",
			"-z",
			"--others",
			"--directory",
			"--",
			":/",
		) ?? "";
	for (const path of untracked.split("\0").filter(Boolean)) {
		if (kept.includes(basename(path.replace(/\/$/, "")))) continue;
		const full = join(worktree, path);
		unlinkLinksIn(full.replace(/[\\/]$/, ""));
		rmSync(full, { recursive: true, force: true, maxRetries: 10 });
	}
}

/** What an install reads besides packages' own source: a lockfile, a manifest, a package manager's or Python's settings. */
const INSTALL_INPUT =
	/(^|\/)(package\.json|package-lock\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|yarn\.lock|bun\.lockb?|\.npmrc|\.yarnrc(\.yml)?|pyproject\.toml|uv\.lock|poetry\.lock|requirements[^/]*\.txt)$/;
/** The scripts a package manager runs at an install: a package with one may build itself from the source beside it. */
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall", "prepare"];

/**
 * Whether an install made at `from` serves `to` (T19, option B): no install input changed between them, and no changed
 * file is in the folder of a package that builds itself at its install (847d828d: a database client built from the
 * project's source). A git that cannot say is no.
 */
export function installServes(
	repoRoot: string,
	from: string,
	to: string,
): boolean {
	const changed = gitOutput(repoRoot, "diff", "--name-only", from, to);
	if (changed === undefined) return false;
	const paths = changed.split("\n").filter(Boolean);
	if (paths.some((path) => INSTALL_INPUT.test(path))) return false;
	const builders = (
		gitOutput(repoRoot, "ls-tree", "-r", "--name-only", to) ?? ""
	)
		.split("\n")
		.filter((path) => /(^|\/)package\.json$/.test(path))
		.filter((manifest) => {
			const { scripts } = (jsonAt(repoRoot, to, manifest) ?? {}) as {
				scripts?: Record<string, unknown>;
			};
			return INSTALL_SCRIPTS.some((name) => scripts?.[name] !== undefined);
		})
		.map((manifest) => manifest.replace(/(^|\/)package\.json$/, ""));
	return !paths.some((path) =>
		builders.some((folder) => !folder || path.startsWith(`${folder}/`)),
	);
}

/** The commit held from git's clean-up under a name of the bench's own, whatever becomes of its branch. */
export function holdCommit(
	repoRoot: string,
	project: string,
	version: string,
	commit: string,
): void {
	const ref = `refs/gbench/${project}/${version}`;
	const held = gitOutput(repoRoot, "rev-parse", "--verify", "--quiet", ref);
	if (held === commit) return;
	// another home's bench may hold its own version of that name
	gitOutput(
		repoRoot,
		"update-ref",
		held ? `${ref}-${commit.slice(0, 7)}` : ref,
		commit,
	);
}

/** Whether what is checked out in a folder is the commit, or was built on it. */
export const isBuiltOn = (folder: string, commit: string): boolean =>
	gitOutput(folder, "merge-base", "--is-ancestor", commit, "HEAD") !==
	undefined;

/** A branch name there is none of yet: `name`, else `name-2`, `name-3`. */
export function freeBranch(repoRoot: string, name: string): string {
	const held = new Set(
		(
			gitOutput(
				repoRoot,
				"for-each-ref",
				"--format=%(refname:short)",
				"refs/heads",
			) ?? ""
		).split("\n"),
	);
	for (let n = 1; ; n++) {
		const branch = n > 1 ? `${name}-${n}` : name;
		if (!held.has(branch)) return branch;
	}
}

/** Whether git holds `path`, or a file under it. */
export const isHeldByGit = (worktree: string, path: string): boolean =>
	Boolean(gitOutput(worktree, "ls-files", "--", path));

/** Two commits name the same code: equal, or one a short form of the other (node-replay FIX8). */
export const isSameCommit = (one: string, other: string): boolean =>
	one.startsWith(other) || other.startsWith(one);

/** `ref` names `commit` now: another name for the same code (`main`, then its sha). */
export const namesCommit = (
	folder: string,
	ref: string,
	commit: string,
): boolean => {
	const named = refNamed(folder, ref);
	return !!named && isSameCommit(named.commit, commit);
};

/** What `commit` holds that `original` does not, itself first, then its ancestors, the nearest before the farther. */
export const commitsOver = (
	repoRoot: string,
	commit: string,
	original: string,
): string[] =>
	(
		gitOfCommits(
			[commit, original],
			repoRoot,
			"rev-list",
			"--topo-order",
			commit,
			`^${original}`,
		) ?? ""
	)
		.split("\n")
		.filter(Boolean);

export function removeWorktree(repoRoot: string, path: string): void {
	unlinkLinksIn(path);
	gitOutput(repoRoot, "worktree", "remove", "--force", path);
}

/** T59a: a worktree the bench made, gone whole: what git left of it removed, its own record in the repository dropped
 * (removed again once its folder is gone), never a repo-wide prune that would drop the person's worktrees on an
 * unmounted drive (T96 #7); a folder no repository holds any more removed all the same. */
export function removeBenchWorktree(
	repoRoot: string | undefined,
	path: string,
): void {
	if (repoRoot) removeWorktree(repoRoot, path);
	else unlinkLinksIn(path);
	rmSync(path, { recursive: true, force: true, maxRetries: 10 });
	if (repoRoot) gitOutput(repoRoot, "worktree", "remove", "--force", path);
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

/** One file changed from a commit to another, as `git diff --numstat` counts it. */
type FileChange = Omit<VersionDiff["files"][number], "hunks">;

/** What changed from one commit to another, file by file. */
export const changesBetween = (
	folder: string,
	from: string,
	to: string,
): FileChange[] =>
	(gitOutput(folder, "diff", "--numstat", from, to) ?? "")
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

/** What serving a version writes beside its code, the JS CLI's line in `.gitignore` included: no change of its code. */
const WRITTEN_BY_SERVING =
	/(^|\/)(\.gitignore|\.langgraph_api|node_modules|__pycache__|[^/]*\.egg-info)(\/|$)/;

/** The names a commit holds in one of its folders (`""` its root); none where it has no such folder. */
export const filesInCommit = (
	repoRoot: string,
	commit: string,
	folder: string,
): string[] =>
	(
		gitOfCommits(
			[commit],
			repoRoot,
			"ls-tree",
			"--full-tree",
			"--name-only",
			folder ? `${commit}:${folder}` : commit,
		) ?? ""
	)
		.split("\n")
		.filter(Boolean);

/** A file's text as a commit holds it. */
export const textInCommit = (
	repoRoot: string,
	commit: string,
	path: string,
): string | undefined =>
	gitOfCommits([commit], repoRoot, "show", `${commit}:${path}`);

/** A commit's code in one word, the same for two commits that hold the same. */
export function codeOf(repoRoot: string, commit: string): string {
	const held = treesOf.get(commit);
	if (held) return held;
	const tree = gitOutput(repoRoot, "rev-parse", `${commit}^{tree}`);
	// a full commit id names one tree for ever; a ref may move
	if (tree && FULL_COMMIT.test(commit)) treesOf.set(commit, tree);
	return tree ?? commit;
}

const treesOf = new Map<string, string>();

/** The longest diff text the page is sent: past it, the files after are named with their counts only. */
const DIFF_TEXT_MAX = 400_000;

/** One commit's code against another's as `git diff` gives it, file by file with its counts. */
export function diffBetween(
	folder: string,
	from: string,
	to: string,
): Pick<VersionDiff, "files" | "cut"> {
	const text =
		gitOutput(folder, "diff", "--no-color", "--no-ext-diff", from, to) ?? "";
	const counts = new Map(
		changesBetween(folder, from, to).map((each) => [each.path, each]),
	);
	const files: VersionDiff["files"] = [];
	let size = 0;
	let cut = false;
	for (const part of text.split(/^(?=diff --git )/m).filter(Boolean)) {
		const path = /^diff --git a\/.* b\/(.*)$/m.exec(part)?.[1] ?? "";
		const at = part.search(/^@@/m);
		const hunks = at < 0 ? "" : part.slice(at);
		cut ||= size + hunks.length > DIFF_TEXT_MAX;
		const { added = 0, removed = 0 } = counts.get(path) ?? {};
		files.push({ path, added, removed, hunks: cut ? "" : hunks });
		size += hunks.length;
	}
	return { files, ...(cut ? { cut } : {}) };
}
