// node tools/pre-merge.mjs <branch> [<tip>]   (tip: swarm/store-capture by default; run from the repository)
// Before a merge (T41): prints `git diff --stat <tip>...<branch>`, what the merge touches, then refuses (exit 1) when the
// merge would undo work the branch never saw: a file or lines at the tip, added by a commit the tip gained after the
// branch's work began, that the merged tree lacks. 74243e23 was such a merge: a branch squashed onto a newer tip with its
// old tree, 3,684 lines of T4 gone. Each such file is named with the commits that added what would go. Exit 0 otherwise.
import { spawnSync } from "node:child_process";

const PINNING =
	/^GIT_(DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|NAMESPACE|PREFIX)$/;
// git names its folder here: an inherited GIT_DIR would act on another repository (T35)
const environment = Object.fromEntries(
	Object.entries(process.env).filter(([name]) => !PINNING.test(name)),
);

/** git's output, or the refusal git gave, thrown. */
export function git(folder, ...args) {
	const done = spawnSync("git", ["-C", folder, ...args], {
		encoding: "utf8",
		env: environment,
		windowsHide: true,
		maxBuffer: 1e9,
	});
	if (done.status !== 0)
		throw new Error(`git ${args[0]}: ${done.stderr.trim()}`);
	return done.stdout;
}

/** The commits that added lines `from`..`from + count - 1` of `file` at `tip`. */
const addedBy = (folder, tip, file, from, count) =>
	git(
		folder,
		"blame",
		"--porcelain",
		"-L",
		`${from},+${count}`,
		tip,
		"--",
		file,
	)
		.split("\n")
		.flatMap((line) => /^([0-9a-f]{40}) \d+ \d+/.exec(line)?.[1] ?? []);

/**
 * Where the branch's work began: the tip it was last made or rebased from, as its reflog says; a later `reset --soft`
 * onto a newer tip (74243e23's squash) does not move it. With no reflog, its merge-base with the tip.
 */
function beganAt(folder, branch, tip) {
	let from = branch;
	try {
		const made = git(folder, "reflog", "show", "--format=%H %gs", branch)
			.split("\n")
			.find((line) => / (branch: Created|rebase \(finish\))/.test(line));
		if (made) from = made.split(" ")[0];
	} catch {
		// a branch with no reflog: its merge-base
	}
	return git(folder, "merge-base", tip, from).trim();
}

/** What merging `branch` at `tip` would undo: each file with the commits, newer than the branch's start, whose lines would go. */
export function undone(folder, branch, tip) {
	const lines = (text) => text.split("\n").filter(Boolean);
	const theirs = new Set(
		lines(git(folder, "rev-list", `${beganAt(folder, branch, tip)}..${tip}`)),
	);
	if (!theirs.size) return [];
	// the tree the merge would leave; one that does not merge clean is the board's to hand back
	const merged = lines(
		git(folder, "merge-tree", "--write-tree", tip, branch),
	)[0];
	const found = new Map();
	let file;
	for (const line of git(
		folder,
		"diff",
		"-U0",
		"--no-renames",
		tip,
		merged,
	).split("\n")) {
		const header = /^--- (?:a\/(.+)|\/dev\/null)$/.exec(line);
		if (header) file = header[1];
		const hunk = /^@@ -(\d+)(?:,(\d+))? /.exec(line);
		if (!file || !hunk || hunk[2] === "0") continue;
		for (const commit of addedBy(
			folder,
			tip,
			file,
			Number(hunk[1]),
			Number(hunk[2] ?? 1),
		))
			if (theirs.has(commit))
				found.set(
					file,
					new Set([...(found.get(file) ?? []), commit.slice(0, 8)]),
				);
	}
	return [...found].map(([path, commits]) => ({
		file: path,
		commits: [...commits],
	}));
}

if (import.meta.main ?? process.argv[1]?.endsWith("pre-merge.mjs")) {
	const [branch, tip = "swarm/store-capture"] = process.argv.slice(2);
	if (!branch) {
		console.error("usage: node tools/pre-merge.mjs <branch> [<tip>]");
		process.exit(2);
	}
	const folder = process.cwd();
	process.stdout.write(git(folder, "diff", "--stat", `${tip}...${branch}`));
	const lost = undone(folder, branch, tip);
	for (const { file, commits } of lost)
		console.log(
			`refused: ${file} would lose what ${commits.join(", ")} added after this branch's work began`,
		);
	if (lost.length) {
		console.log(
			`rebase ${branch} onto ${tip} keeping their lines, then run this again`,
		);
		process.exit(1);
	}
	console.log(`ok: ${branch} undoes nothing added at ${tip} after it began`);
}
