// A version's life (node-replay#D2): added from a worktree or pinned from a ref, served, stopped.
import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import type { VersionDiff, VersionsSetup } from "@graph-bench/contracts";
import { gbenchLine } from "../lib/command-lines";
import type { VerbContext } from "../lib/verb-handler";
import type { Records, VersionFileChange, VersionRecord } from "../records";
import {
	INSTALL_LIMIT_S,
	ORIGINAL_NAME,
	READY_LIMIT_DEFAULT_S,
} from "./consts";
import { type CopySource, copySourceOf } from "./copied-files";
import { copyPathsOf, projectPlaceOf, serveCommandOf } from "./project-config";
import {
	addDetachedWorktree,
	changesAgainst,
	changesBetween,
	checkoutOf,
	codeIdOf,
	commitOf,
	commitsOver,
	diffAgainst,
	isSameCommit,
	removeWorktree,
	repoRootOf,
	worktreeRootOf,
} from "./version-git";
import { VersionRefused } from "./version-refused";
import {
	isWorktreeGone,
	type Served,
	serveVersion,
	stopSuperseded,
	stopVersion,
} from "./version-server";

/** The project's records and the folder its instance serves: where every version is read and written. */
export interface VersionsAt {
	records: Records;
	folder: string;
	/** What a version is served with, when it is not the caller's own files: each line once. */
	notes?: string[];
	/** Told each of them as it is known, before anything is sent. */
	say?: (line: string) => void;
	/** Where the copied files come from, chosen once for a command: what it then puts in a worktree changes nothing. */
	source?: CopySource;
}

/** A command's own: its lines go out at once where its caller listens, else with its answer. */
export const versionsAt = ({
	records,
	folder,
	notes,
	say,
}: VerbContext<Records>): VersionsAt => ({
	records,
	folder,
	...(say ? { notes: [], say } : notes ? { notes } : {}),
});

const VERSION_NAME = /^[A-Za-z][\w.-]*$/;
const RESERVED_NAMES = [ORIGINAL_NAME, "all"];

/**
 * `version add <name> --worktree <path> --why '…'`: the worktree's checkout, its files against the original. Re-pointed
 * (its worktree now at another commit), its server serving the old code is stopped first (GUI-3).
 */
export async function addVersion(
	at: VersionsAt,
	name: string,
	{ worktree: given, why }: { worktree: string; why?: string },
): Promise<VersionRecord> {
	// FIX4: a subfolder of a worktree names that worktree; the project's folder is joined onto its root once, when served
	const worktree = worktreeRootOf(given);
	if (!VERSION_NAME.test(name) || RESERVED_NAMES.includes(name))
		throw new VersionRefused(
			`${name} cannot name a version: a letter, then letters, digits, . _ -; not ${RESERVED_NAMES.join(" or ")}`,
			[gbenchLine("version", "add", "v2", "--worktree", worktree)],
		);
	const original = originalOf(at);
	const held = at.records.versions.get(name);
	if (held && held.worktree !== worktree)
		throw new VersionRefused(
			`${name} is the version at ${held.worktree} already`,
			[gbenchLine("version", "stop", name), "gbench version list"],
		);
	const checkout = checkoutOf(worktree);
	if (held && held.commit !== checkout.commit)
		await stopVersion(at.records, held);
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

/** The checkout's HEAD, pinned when no original is (node-replay#D18: a project with no gbench.json and no pin works). */
const DEFAULT_ORIGINAL_REF = "HEAD";

/** The pinned original; none yet, the checkout's HEAD pinned now. */
function originalOf(at: VersionsAt): VersionRecord {
	return (
		at.records.versions.get(ORIGINAL_NAME) ??
		pinCommit(at, DEFAULT_ORIGINAL_REF)
	);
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
	return pinCommit(at, ref);
}

/** The original made at `ref`'s commit, none held or the held one already stopped and removed. */
function pinCommit(at: VersionsAt, ref: string): VersionRecord {
	const repoRoot = repoRootOf(at.folder);
	const commit = commitOf(repoRoot, ref);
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
	{
		readyLimitS = READY_LIMIT_DEFAULT_S,
		holds = false,
	}: { readyLimitS?: number; holds?: boolean } = {},
): Promise<Served> {
	const version = versionNamed(at, name);
	if (isWorktreeGone(version))
		throw new VersionRefused(
			`${name} is missing: its worktree ${version.worktree} is gone`,
			[
				gbenchLine("version", "rm", name),
				gbenchLine(
					"version",
					"add",
					name,
					"--worktree",
					"<path>",
					"--why",
					"<what it changes>",
				),
			],
		);
	const repoRoot = repoRootOf(at.folder);
	const place = projectPlaceOf(at.folder);
	const say = (line: string) => {
		if (at.notes?.includes(line)) return;
		at.notes?.push(line);
		at.say?.(line);
	};
	at.source ??= copySourceOf(
		place.config,
		place.folder,
		repoRoot,
		at.records.versions.list(),
		say,
	);
	return serveVersion(at.records, version, {
		config: place.config,
		source: at.source,
		folder: at.folder,
		holds,
		say,
		inRepo: relative(repoRoot, place.folder).replaceAll("\\", "/"),
		logsFolder: join(at.records.project.recordsFolder, "versions", "logs"),
		installLimitMs: INSTALL_LIMIT_S * 1000,
		readyLimitMs: readyLimitS * 1000,
	});
}

/** A server `stop` ended: a version's current one, or one superseded that no version records any more (GUI-3). */
export interface StoppedServer {
	name: string;
	port?: number;
	superseded?: true;
}

/** The versions stopped: their servers ended, ports free, copies gone; `all` also every superseded server this instance started. */
export async function stop(
	at: VersionsAt,
	which: string,
): Promise<StoppedServer[]> {
	const versions =
		which === "all"
			? at.records.versions
					.list()
					.filter((each) => each.pid !== undefined || each.copied.length > 0)
			: [versionNamed(at, which)];
	for (const version of versions) await stopVersion(at.records, version);
	const stopped: StoppedServer[] = versions.map(({ name, port }) => ({
		name,
		...(port ? { port } : {}),
	}));
	if (which !== "all") return stopped;
	const superseded = await stopSuperseded(at.records);
	return [
		...stopped,
		...superseded.map(({ name, port }) => ({
			name,
			port,
			superseded: true as const,
		})),
	];
}

/** `version rm <name>`: its server stopped, its record dropped; a worktree is removed only when gbench made it. */
export async function removeVersion(
	at: VersionsAt,
	name: string,
): Promise<VersionRecord> {
	const version = at.records.versions.get(name);
	if (!version)
		throw new VersionRefused(`no version ${name}`, ["gbench version list"]);
	await stopVersion(at.records, version);
	if (version.madeWorktree && !isWorktreeGone(version))
		removeWorktree(repoRootOf(at.folder), version.worktree);
	at.records.versions.remove(name);
	return version;
}

/**
 * What a version changes against the one it was branched from, where git shows it, else the one added just before it; or
 * the version whose very code it has.
 */
export type VersionStep =
	| { sameCodeAs: string }
	| { since: string; isParent: boolean; changes: VersionFileChange[] };

/** Each added version's step, by name: against the original alone, versions of one size look the same. */
export function versionStepsOf(at: VersionsAt): Map<string, VersionStep> {
	const repoRoot = repoRootOf(at.folder);
	const versions = at.records.versions
		.list()
		.sort((one, other) =>
			one.original !== other.original
				? Number(other.original) - Number(one.original)
				: one.added.localeCompare(other.added),
		);
	const ids = versions.map((each) => codeIdOf(repoRoot, each));
	return new Map(
		versions.slice(1).map((version, index) => {
			const twin = ids.indexOf(ids[index + 1] as string);
			const parent = parentOf(repoRoot, version, versions);
			const base = parent ?? (versions[index] as VersionRecord);
			return [
				version.name,
				twin <= index
					? { sameCodeAs: (versions[twin] as VersionRecord).name }
					: {
							since: base.name,
							isParent: parent !== undefined,
							changes: isWorktreeGone(version)
								? changesBetween(repoRoot, base.commit, version.commit)
								: changesAgainst(version.worktree, base.commit),
						},
			];
		}),
	);
}

/** The added version whose commit is the nearest ancestor; one the original already holds shows nothing. */
function parentOf(
	repoRoot: string,
	version: VersionRecord,
	byAdded: VersionRecord[],
): VersionRecord | undefined {
	const [original, ...added] = byAdded as [VersionRecord, ...VersionRecord[]];
	// two at one commit: the one added later was branched from the other
	const before = added.slice(0, added.indexOf(version));
	return commitsOver(repoRoot, version.commit, original.commit).flatMap(
		(commit, depth) =>
			(depth ? added : before).filter((each) =>
				isSameCommit(each.commit, commit),
			),
	)[0];
}

/** The versions that can be served: their worktrees on disk (node-replay FIX5). */
export const presentVersionsOf = (
	records: Pick<Records, "versions">,
): VersionRecord[] =>
	records.versions.list().filter((each) => !isWorktreeGone(each));

export function versionNamed(at: VersionsAt, name: string): VersionRecord {
	if (name === ORIGINAL_NAME) return originalOf(at);
	const version = at.records.versions.get(name);
	if (!version)
		throw new VersionRefused(`no version ${name}`, ["gbench version list"]);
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

/** The keys a graph's replay requires of a recorded run (`replay.<graph>.requires`, `configurable.<key>`); none without gbench.json. */
export function replayRequiresOf(folder: string, graph: string): string[] {
	return projectPlaceOf(folder).config.replay?.[graph]?.requires ?? [];
}

/** gbench.json's `versions` as the wizard shows them, the defaults filled in, or why they cannot be read (node-replay T10, #D18). */
export function versionsSetupOf(folder: string): VersionsSetup {
	try {
		const { config, folder: placeFolder } = projectPlaceOf(folder);
		const { install } = config.versions;
		const copy = copyPathsOf(config, placeFolder);
		return {
			serve: serveCommandOf(config, placeFolder),
			...(install ? { install } : {}),
			...(copy.length ? { copy } : {}),
		};
	} catch (error) {
		if (error instanceof VersionRefused) return { missing: error.message };
		throw error;
	}
}
