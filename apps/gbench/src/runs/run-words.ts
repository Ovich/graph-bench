// The words a run's states are said in, the same in every verb (v3-F10, F14, F15).
import type { RunInterrupt } from "@graph-bench/contracts";

/** v3-F14: one wording for an interrupt, in run, wait, resume, show and the Activity. */
export function interruptWords(
	interrupt: Pick<RunInterrupt, "kind" | "node">,
): string {
	switch (interrupt.kind) {
		case "static":
			return `waiting before ${interrupt.node} (static)`;
		case "dynamic":
			return `asking at ${interrupt.node} (dynamic)`;
	}
}

/** v3-F10: a run whose thread the server no longer has (deleted at its end, or lost in a restart). */
export const THREAD_GONE_WORDS =
	"ended: its thread is gone from the server, kept as far as seen";

/** A run whose end was never read and whose thread its server no longer has: restarted mid-run, how it ended unknown. */
export const THREAD_LOST_WORDS =
	"lost: its server no longer has its thread (restarted while it ran?); how it ended is unknown";

/** A run whose thread the server no longer has (v3-F10). */
export function threadGone(run: { threadStatus?: string | null }): boolean {
	return run.threadStatus === "gone";
}

/** v3-F15: where a bench run ran, as a sentence. */
export function ranInWords(worktree: string, commit: string): string {
	return commit === NOT_A_GIT_REPOSITORY
		? `in ${worktree} (not a git repository)`
		: `in ${worktree} at ${commit}`;
}

/**
 * Where a run's code was, `fixes@1a2b3c4`, `+` after a commit with changes of its own; the part that is known, empty
 * for none. Said only when the project's runs come from several checkouts.
 */
export function codeWords(run: { branch?: string; commit: string }): string {
	const [, sha, changed] =
		/^([0-9a-f]{7})[0-9a-f]*(\+)?/.exec(run.commit) ?? [];
	return [run.branch, sha && `${sha}${changed ?? ""}`]
		.filter(Boolean)
		.join("@");
}

export const NOT_A_GIT_REPOSITORY = "not a git repository";

/** A node path with consecutive repeats folded: `plan → research ×150 → write` (R8). */
export function nodesText(nodes: string[]): string {
	const folded: { node: string; times: number }[] = [];
	for (const node of nodes) {
		const last = folded.at(-1);
		if (last?.node === node) last.times++;
		else folded.push({ node, times: 1 });
	}
	return folded
		.map(({ node, times }) => (times > 1 ? `${node} ×${times}` : node))
		.join(" → ");
}
