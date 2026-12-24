// A run's labels (grades#1252): the graph's version it ran and the case it ran, for rates per case and version.
import { type GitAnswer, git, gitSoon } from "../lib/git";
import type { Records } from "../records";
import { RUNS_SCAN_MAX } from "./consts";
import { NOT_A_GIT_REPOSITORY } from "./run-words";

const outputIfDone = ({ isDone, output }: GitAnswer) =>
	isDone ? output : undefined;

/** What the version is read from: the commit, its diff, its untracked files. */
const VERSION_READS = [
	["rev-parse", "HEAD"],
	["diff", "HEAD"],
	["status", "--porcelain"],
];

/** The graph's version (grades#1252): the commit, `<sha>+<8 hex>` when the tree is dirty. The hash covers `git diff HEAD`
 * and the untracked files' names only (partial: an untracked file's content does not move it). */
export const commitOf = (folder: string): string =>
	versionOf(
		...(VERSION_READS.map((args) =>
			outputIfDone(git(folder, ...args)),
		) as Reads),
	);

/** G-2: how long a checkout's version, read with three git runs, is taken again for the app's next runs. */
const APP_COMMIT_KEPT_MS = 5_000;
const APP_COMMITS_KEPT_MOST = 32;
const commitsRead = new Map<string, { commit: string; at: number }>();

/** The checkout's version as `commitOf` reads it, read once per few seconds: a recording makes runs by the dozen. */
export function commitNowOf(folder: string): string {
	const kept = commitsRead.get(folder);
	if (kept && performance.now() - kept.at < APP_COMMIT_KEPT_MS)
		return kept.commit;
	const commit = commitOf(folder);
	commitsRead.delete(folder);
	commitsRead.set(folder, { commit, at: performance.now() });
	// no cache without a bound: a project has a few checkouts
	if (commitsRead.size > APP_COMMITS_KEPT_MOST)
		commitsRead.delete(commitsRead.keys().next().value as string);
	return commit;
}

/** `commitOf`, read without holding the instance. */
export const commitOfSoon = async (folder: string): Promise<string> =>
	versionOf(
		...((await Promise.all(
			// in their own processes, the instance answering meanwhile (T38: three git runs per start held it)
			VERSION_READS.map(async (args) =>
				outputIfDone(await gitSoon(folder, ...args)),
			),
		)) as Reads),
	);

type Reads = [string | undefined, string | undefined, string | undefined];

function versionOf(...[head, diffRead, status]: Reads): string {
	const sha = head?.trim();
	if (!sha) return NOT_A_GIT_REPOSITORY;
	const diff = diffRead ?? "";
	const untracked = (status ?? "")
		.split(/\r?\n/)
		.filter((line) => line.startsWith("??"))
		.join("\n");
	if (!diff && !untracked) return sha;
	const hash = new Bun.CryptoHasher("sha256")
		.update(`${diff.replace(/\r\n/g, "\n")}\n${untracked}`)
		.digest("hex");
	return `${sha}+${hash.slice(0, 8)}`;
}

/** The case and config of the newest run on a thread (grades#1252, run-config#1254), for a resume to carry on. */
export function labelsOfThread(
	records: Records,
	graphId: string,
	threadId: string,
): { caseName?: string; config?: Record<string, unknown> } {
	const newest = records.runs
		.list({ graphId, limit: RUNS_SCAN_MAX })
		.find((run) => run.threadId === threadId);
	return {
		...(newest?.caseName ? { caseName: newest.caseName } : {}),
		...(newest?.config ? { config: newest.config } : {}),
	};
}

/** A config's short hash (run-config#1254 D4): its canonical JSON, keys sorted at every level, so order is moot. */
export function configHashOf(config: Record<string, unknown>): string {
	const canonical = (value: unknown): unknown =>
		Array.isArray(value)
			? value.map(canonical)
			: value && typeof value === "object"
				? Object.fromEntries(
						Object.keys(value)
							.sort()
							.map((key) => [
								key,
								canonical((value as Record<string, unknown>)[key]),
							]),
					)
				: value;
	return new Bun.CryptoHasher("sha256")
		.update(JSON.stringify(canonical(config)))
		.digest("hex")
		.slice(0, 8);
}

/** run-node#1247: the node a `run --node` on this thread started at, its goto's node (T75); none for a thread no node run made. */
export function nodeRunStartOf(
	records: Records,
	graphId: string,
	threadId: string,
): string | undefined {
	return records.runs
		.list({ graphId, limit: RUNS_SCAN_MAX })
		.find((run) => run.threadId === threadId && run.startedAtNode)
		?.startedAtNode;
}
