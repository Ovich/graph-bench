// A run's labels (grades#1252): the graph's version it ran and the case it ran, for rates per case and version.
import type { Records } from "../records";
import { RUNS_SCAN_MAX } from "./consts";
import { NOT_A_GIT_REPOSITORY } from "./run-words";

const gitOut = (folder: string, args: string[]) => {
	const git = Bun.spawnSync(["git", ...args], {
		cwd: folder,
		windowsHide: true,
		stderr: "ignore",
	});
	return git.exitCode === 0 ? git.stdout.toString() : undefined;
};

/** The graph's version (grades#1252): the commit, `<sha>+<8 hex>` when the tree is dirty. The hash covers `git diff HEAD`
 * and the untracked files' names only (partial: an untracked file's content does not move it). */
export function commitOf(folder: string): string {
	const sha = gitOut(folder, ["rev-parse", "HEAD"])?.trim();
	if (!sha) return NOT_A_GIT_REPOSITORY;
	const diff = gitOut(folder, ["diff", "HEAD"]) ?? "";
	const untracked = (gitOut(folder, ["status", "--porcelain"]) ?? "")
		.split(/\r?\n/)
		.filter((line) => line.startsWith("??"))
		.join("\n");
	if (!diff && !untracked) return sha;
	const hash = new Bun.CryptoHasher("sha256")
		.update(`${diff.replace(/\r\n/g, "\n")}\n${untracked}`)
		.digest("hex");
	return `${sha}+${hash.slice(0, 8)}`;
}

/** The case of the newest run on a thread (grades#1252), for a resume to carry on. */
export function caseOfThread(
	records: Records,
	graphId: string,
	threadId: string,
): { caseName?: string } {
	const newest = records.runs
		.list({ graphId, limit: RUNS_SCAN_MAX })
		.find((run) => run.threadId === threadId);
	return newest?.caseName ? { caseName: newest.caseName } : {};
}
