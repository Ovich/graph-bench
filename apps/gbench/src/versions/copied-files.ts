// The files git does not hold that a version is served with (gbench.json's `versions.copy`): all from one checkout, the
// caller's when it holds them, and followed by content, so a version shared by every checkout never keeps one's files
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
import { isAbsolute, join, posix, relative, resolve } from "node:path";
import { otherCheckoutsOf } from "../lib/repository";
import type { VersionRecord } from "../records";
import { copyPathsOf, type ProjectConfig } from "./project-config";
import { isHeldByGit, unlinkLinksIn } from "./version-git";
import { VersionRefused } from "./version-refused";

/** Where a version's files come from: `from` holds every one of `paths`. */
export interface CopySource {
	from: string;
	paths: string[];
}

/** One path of a version: where it comes from and goes, whose it is, and whether it is there as its source has it. */
export interface CopiedFile {
	path: string;
	from: string;
	/** Relative to the version's worktree, with `/`, as its record lists it. */
	inWorktree: string;
	/** gbench put it there: recorded, or in a worktree gbench made and not git's; the worktree's own is left alone. */
	isOurs: boolean;
	state: "missing" | "same" | "different";
}

/** A worktree gbench made for a version, of this home or another: what it holds was copied from a checkout. */
const MADE_FOR_VERSION = /[\\/]projects[\\/][0-9a-f]{16}[\\/]versions[\\/]/;

/**
 * The caller's checkout when it holds every path, else the main one, else another of the repository; never mixed. `say`
 * is told which, when it is not the caller's. The env file `langgraph.json` names is optional; a path gbench.json names
 * is not. What gbench put in a version's worktree is not its checkout's own, the caller's included.
 */
export function copySourceOf(
	config: ProjectConfig,
	folder: string,
	repoRoot: string,
	versions: VersionRecord[],
	say: (line: string) => void,
): CopySource {
	const named = config.versions.copy;
	const inRepo = relative(resolve(repoRoot), folder);
	const folders = [
		folder,
		...otherCheckoutsOf(folder)
			.filter((root) => !MADE_FOR_VERSION.test(root))
			.map((root) => join(root, inRepo)),
	];
	const putByGbench = new Set(
		versions.flatMap(({ worktree, copied }) =>
			copied.map((path) => join(worktree, path)),
		),
	);
	const holds = (each: string, path: string) =>
		!putByGbench.has(join(each, path)) && existsSync(join(each, path));
	const lackedBy = (each: string) =>
		(named ?? []).filter((path) => !holds(each, path));
	for (const from of folders) {
		const paths = copyPathsOf(config, from).filter((path) => holds(from, path));
		if (named ? lackedBy(from).length : !paths.length) continue;
		if (from !== folder)
			say(
				`files copied from ${from}: this checkout lacks ${(named ? lackedBy(folder) : paths).join(", ")}`,
			);
		return { from, paths };
	}
	if (!named) return { from: folder, paths: [] };
	// the one that lacks the least is the one to complete
	const [nearest, ...rest] = folders
		.slice(1)
		.sort((one, other) => lackedBy(one).length - lackedBy(other).length);
	throw new VersionRefused(
		`versions.copy: no checkout holds every path it names; this one lacks ${lackedBy(folder).join(", ")}${nearest ? `, ${nearest} lacks ${lackedBy(nearest).join(", ")}` : ""}${rest.length ? `, and ${rest.length} more looked in` : ""}`,
		[`put ${lackedBy(folder).join(", ")} in ${folder}, or fix gbench.json`],
	);
}

/** Every path of the source as a version's worktree has it now. */
export function copiedFilesOf(
	version: VersionRecord,
	source: CopySource,
	inRepo: string,
): CopiedFile[] {
	return source.paths.map((path) => {
		const inWorktree = posix.join(inRepo, path);
		const to = join(version.worktree, inWorktree);
		const inside = relative(version.worktree, to);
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
			isOurs:
				!held ||
				version.copied.includes(inWorktree) ||
				(version.madeWorktree && !isHeldByGit(version.worktree, inWorktree)),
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
	version: VersionRecord,
	files: CopiedFile[],
	record: (copied: string[]) => void,
): string[] {
	const copied: string[] = [];
	for (const file of files.filter((each) => each.isOurs)) {
		copied.push(file.inWorktree);
		record(copied);
		if (file.state === "same") continue;
		const to = join(version.worktree, file.inWorktree);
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
