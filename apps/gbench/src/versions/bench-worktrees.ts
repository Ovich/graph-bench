// What the bench writes in git for its versions: its own worktrees made, put on a commit, cleaned and removed; a commit held.
import {
	existsSync,
	lstatSync,
	readdirSync,
	rmSync,
	unlinkSync,
} from "node:fs";
import { basename, join } from "node:path";
import { gitOutput, pathWord, ran } from "./reading/version-git";
import { VersionRefused } from "./reading/version-refused";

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
