// The files git does not hold that a version is served with (gbench.json's `versions.copy`): all from the caller's
// checkout, never another's, and followed by content, so a version shared by every checkout never keeps one's files
// under another's replay. Compared by hash, named in what is said, never shown.

import { createHash } from "node:crypto";
import {
	cpSync,
	existsSync,
	lstatSync,
	readdirSync,
	readFileSync,
	readlinkSync,
	rmSync,
} from "node:fs";
import { isAbsolute, join, posix, relative } from "node:path";
import { unlinkLinksIn } from "./bench-worktrees";
import { copyPathsOf, type GbenchJson } from "./reading/project-config";
import { isHeldByGit } from "./reading/version-git";
import { VersionRefused } from "./reading/version-refused";

/** Where a version's files come from: `from` holds every one of `paths`. */
export interface CopySource {
	from: string;
	paths: string[];
}

/** One path of a version: where it comes from and goes, whose it is, and whether it is there as its source has it. */
export interface CopiedFile {
	path: string;
	from: string;
	/** Relative to the worktree it goes in, with `/`, as its version's record lists it. */
	inWorktree: string;
	/** Not git's: one the commit holds is left alone. */
	isOurs: boolean;
	state: "missing" | "same" | "different";
}

/**
 * The caller's checkout (in a work folder, the one it is of), and only it: another checkout's files are its own, never taken. The env file
 * `langgraph.json` names is optional; a path gbench.json names is not, and is refused with the fix when this checkout lacks it.
 */
export function copySourceOf(config: GbenchJson, folder: string): CopySource {
	const holds = (path: string) => existsSync(join(folder, path));
	const lacked = (config.versions.copy ?? []).filter((path) => !holds(path));
	if (lacked.length)
		throw new VersionRefused(
			`versions.copy: this checkout lacks ${lacked.join(", ")}; files are never taken from another checkout`,
			[
				`put ${lacked.join(", ")} in ${folder}, or take ${lacked.length > 1 ? "them" : "it"} out of versions.copy in gbench.json`,
			],
		);
	return { from: folder, paths: copyPathsOf(config, folder).filter(holds) };
}

/** Every path of the source as the worktree a version is served from has it now. */
export function copiedFilesOf(
	worktree: string,
	source: CopySource,
	inRepo: string,
): CopiedFile[] {
	return source.paths.map((path) => {
		const inWorktree = posix.join(inRepo, path);
		const to = join(worktree, inWorktree);
		const inside = relative(worktree, to);
		if (inside.startsWith("..") || isAbsolute(inside))
			throw new VersionRefused(
				`versions.copy names ${path}, outside the worktree`,
				["fix gbench.json: copy paths are relative to its folder"],
			);
		const from = join(source.from, path);
		const held = contentOf(to);
		return {
			path,
			from,
			inWorktree,
			isOurs: !held || !isHeldByGit(worktree, inWorktree),
			state: !held
				? "missing"
				: held === contentOf(from)
					? "same"
					: "different",
		};
	});
}

/** Puts each of gbench's files as its source has it, `record` told of each before it is written: a stop removes them all. */
export function putFiles(
	worktree: string,
	files: CopiedFile[],
	record: (copied: string[]) => void,
): string[] {
	const copied: string[] = [];
	for (const file of files.filter((each) => each.isOurs)) {
		copied.push(file.inWorktree);
		record(copied);
		if (file.state === "same") continue;
		const to = join(worktree, file.inWorktree);
		// what another checkout put there goes whole; a link in it is unlinked, never followed
		unlinkLinksIn(to);
		rmSync(to, { recursive: true, force: true });
		cpSync(file.from, to, { recursive: true, force: true });
	}
	return copied;
}

/** A file's or folder's content as one hash, links by where they point; undefined when nothing is there. */
function contentOf(path: string): string | undefined {
	const stat = lstatSync(path, { throwIfNoEntry: false });
	if (!stat) return undefined;
	const hash = createHash("sha256");
	if (stat.isSymbolicLink()) hash.update(`link ${readlinkSync(path)}`);
	else if (stat.isDirectory())
		for (const name of readdirSync(path).sort())
			hash.update(`${name}\n${contentOf(join(path, name))}\n`);
	else hash.update(readFileSync(path));
	return hash.digest("hex");
}
