// A version's life (node-replay#D2): added from a worktree or pinned from a ref, served, stopped.
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { VersionDiff, VersionsSetup } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import type { Records, VersionRecord } from "../records";
import {
	INSTALL_LIMIT_S,
	ORIGINAL_NAME,
	READY_LIMIT_DEFAULT_S,
} from "./consts";
import { PROJECT_CONFIG_FILE, readProjectConfig } from "./project-config";
import {
	addDetachedWorktree,
	changesAgainst,
	checkoutOf,
	commitOf,
	diffAgainst,
	removeWorktree,
	repoRootOf,
} from "./version-git";
import { VersionRefused } from "./version-refused";
import { type Served, serveVersion, stopVersion } from "./version-server";

/** The project's records and the folder its instance serves: where every version is read and written. */
export interface VersionsAt {
	records: Records;
	folder: string;
}

const VERSION_NAME = /^[A-Za-z][\w.-]*$/;
const RESERVED_NAMES = [ORIGINAL_NAME, "all"];

/** `version add <name> --worktree <path> --why '…'`: the worktree's checkout, its files against the original. */
export function addVersion(
	at: VersionsAt,
	name: string,
	{ worktree, why }: { worktree: string; why?: string },
): VersionRecord {
	if (!VERSION_NAME.test(name) || RESERVED_NAMES.includes(name))
		throw new VersionRefused(
			`${name} cannot name a version: a letter, then letters, digits, . _ -; not ${RESERVED_NAMES.join(" or ")}`,
			[gbenchLine("version", "add", "v2", "--worktree", worktree)],
		);
	const original = at.records.versions.get(ORIGINAL_NAME);
	if (!original)
		throw new VersionRefused(
			"no original pinned: a version's files are counted against it",
			["gbench version pin main"],
		);
	const held = at.records.versions.get(name);
	if (held && held.worktree !== worktree)
		throw new VersionRefused(
			`${name} is the version at ${held.worktree} already`,
			[gbenchLine("version", "stop", name), "gbench version list"],
		);
	const checkout = checkoutOf(worktree);
	const keptWhy = why ?? held?.why;
	at.records.versions.put({
		name,
		...checkout,
		worktree,
		...(keptWhy === undefined ? {} : { why: keptWhy }),
		original: false,
		madeWorktree: false,
		changes: changesAgainst(worktree, original.commit),
	});
	return at.records.versions.get(name) as VersionRecord;
}

/** `version pin <ref>`: the original is that commit, in a detached worktree gbench makes under the project's home. */
export async function pinOriginal(
	at: VersionsAt,
	ref: string,
): Promise<VersionRecord> {
	const repoRoot = repoRootOf(at.folder);
	const commit = commitOf(repoRoot, ref);
	const held = at.records.versions.get(ORIGINAL_NAME);
	if (held?.commit === commit) return held;
	if (held) {
		await stopVersion(at.records, held);
		if (held.madeWorktree) removeWorktree(repoRoot, held.worktree);
	}
	const worktree = join(
		at.records.project.recordsFolder,
		"versions",
		`${ORIGINAL_NAME}-${commit.slice(0, 12)}`,
	);
	addDetachedWorktree(repoRoot, worktree, commit);
	at.records.versions.put({
		name: ORIGINAL_NAME,
		ref,
		commit,
		worktree,
		original: true,
		madeWorktree: true,
		changes: [],
	});
	for (const version of at.records.versions.list())
		if (!version.original)
			at.records.versions.put({
				...version,
				changes: changesAgainst(version.worktree, commit),
			});
	return at.records.versions.get(ORIGINAL_NAME) as VersionRecord;
}

/** Its server up, reused when it answers; installed and given its copies first. */
export async function serve(
	at: VersionsAt,
	name: string,
	{ readyLimitS = READY_LIMIT_DEFAULT_S }: { readyLimitS?: number } = {},
): Promise<Served> {
	const version = versionNamed(at, name);
	const repoRoot = repoRootOf(at.folder);
	return serveVersion(at.records, version, {
		config: readProjectConfig(repoRoot),
		repoRoot,
		logsFolder: join(at.records.project.recordsFolder, "versions", "logs"),
		installLimitMs: INSTALL_LIMIT_S * 1000,
		readyLimitMs: readyLimitS * 1000,
	});
}

/** The versions stopped: their servers ended, ports free, copies gone. */
export async function stop(
	at: VersionsAt,
	which: string,
): Promise<VersionRecord[]> {
	const versions =
		which === "all"
			? at.records.versions
					.list()
					.filter((each) => each.pid !== undefined || each.copied.length > 0)
			: [versionNamed(at, which)];
	for (const version of versions) await stopVersion(at.records, version);
	return versions;
}

export function versionNamed(at: VersionsAt, name: string): VersionRecord {
	const version = at.records.versions.get(name);
	if (!version)
		throw new VersionRefused(
			`no version ${name}`,
			name === ORIGINAL_NAME
				? ["gbench version pin main"]
				: ["gbench version list"],
		);
	return version;
}

/** A version's code against the original's commit, file by file with its counts; the original against itself has none. */
export function versionDiffOf(
	records: Pick<Records, "versions">,
	name: string,
): VersionDiff | undefined {
	const version = records.versions.get(name);
	const original = records.versions.list().find((each) => each.original);
	if (!version || !original) return undefined;
	if (version.original || !existsSync(version.worktree))
		return { version: name, against: original.name, files: [] };
	const { files, cut } = diffAgainst(version.worktree, original.commit);
	const counts = new Map(version.changes.map((each) => [each.path, each]));
	return {
		version: name,
		against: original.name,
		files: files.map(({ path, hunks }) => ({
			path,
			added: counts.get(path)?.added ?? 0,
			removed: counts.get(path)?.removed ?? 0,
			hunks,
		})),
		...(cut ? { cut: true as const } : {}),
	};
}

/** The keys a graph's replay requires of a recorded run (`replay.<graph>.requires`, `configurable.profile`); none without gbench.json. */
export function replayRequiresOf(folder: string, graph: string): string[] {
	const repoRoot = repoRootOf(folder);
	if (!existsSync(join(repoRoot, PROJECT_CONFIG_FILE))) return [];
	return readProjectConfig(repoRoot).replay?.[graph]?.requires ?? [];
}

/** The folders' repository roots, read once: git is not run again on a page read. */
const repoRoots = new Map<string, string>();

/** gbench.json's `versions` as the wizard shows them, or why they cannot be read (node-replay T10). */
export function versionsSetupOf(folder: string): VersionsSetup {
	try {
		const repoRoot = repoRoots.get(folder) ?? repoRootOf(folder);
		repoRoots.set(folder, repoRoot);
		const { install, serve, copy } = readProjectConfig(repoRoot).versions;
		return {
			serve,
			...(install ? { install } : {}),
			...(copy?.length ? { copy } : {}),
		};
	} catch (error) {
		if (error instanceof VersionRefused) return { missing: error.message };
		throw error;
	}
}
