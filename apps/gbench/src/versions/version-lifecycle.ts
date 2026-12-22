// A version's life: a commit of the folder the agent works in, or the pinned original; held, served, stopped. What is edited
// there since changes nothing: the bench replays the commit from a worktree of its own.
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { sizeOnDisk } from "../lib/folder-size";
import { plural } from "../lib/plural";
import { processIsAlive } from "../lib/process-alive";
import type { VerbContext } from "../lib/verb-handler";
import type { Records, VersionRecord } from "../records";
import {
	INSTALL_LIMIT_S,
	ORIGINAL_NAME,
	READY_LIMIT_DEFAULT_S,
} from "./consts";
import { type CopySource, copySourceOf } from "./copied-files";
import { installText, packagesInCommit } from "./packages";
import { projectPlaceOf } from "./project-config";
import {
	checkoutOf,
	codeOf,
	commitOf,
	commitsOver,
	holdCommit,
	isCheckout,
	isSameCommit,
	removeBenchWorktree,
	removeWorktree,
	repoRootOf,
	subjectOf,
	toplevelOf,
	uncommittedIn,
	worktreeRootOf,
} from "./version-git";
import { VersionRefused } from "./version-refused";
import {
	lastServedOf,
	runFolderOf,
	type Served,
	serveVersion,
	stopSuperseded,
	stopVersion,
	type VersionHook,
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

/** What a folder has committed: what `try` is asked of, read when it is typed. */
export interface Committed {
	commit: string;
	/** Its branch, or the commit where it is on none. */
	ref: string;
	folder: string;
	/** The files changed there since, which the commit has not. */
	uncommitted: string[];
}

export function committedIn(given: string): Committed {
	const folder = worktreeRootOf(given);
	return {
		...checkoutOf(folder),
		folder,
		uncommitted: uncommittedIn(folder),
	};
}

const FILES_SHOWN = 5;
/** `2 files not committed: graph.ts, new-node.ts`. */
export const uncommittedText = (files: readonly string[]): string =>
	`${plural(files.length, "file")} not committed: ${files.slice(0, FILES_SHOWN).join(", ")}${files.length > FILES_SHOWN ? ` and ${files.length - FILES_SHOWN} more` : ""}`;

/** The version a commit is already; none is made. */
export const versionHeldAs = (
	records: Pick<Records, "versions">,
	commit: string,
): VersionRecord | undefined =>
	records.versions
		.list()
		.find((each) => !each.original && isSameCommit(each.commit, commit));

/** A commit as a version: the one made of it, or the next (`v2`, `v3`), its words the commit's own. */
export function versionOfCommit(
	at: VersionsAt,
	{ commit, ref, folder, uncommitted }: Committed,
): VersionRecord {
	const { records } = at;
	const held = versionHeldAs(records, commit);
	if (held) return held;
	// the first one made pins the original too
	originalOf(at);
	const repoRoot = repoRootOf(at.folder);
	// a clone's commit is no commit of this repository
	commitOf(repoRoot, commit);
	const versions = records.versions.list();
	const code = codeOf(repoRoot, commit);
	const twin = versions.find(
		(each) => codeOf(repoRoot, each.commit) === code,
	)?.name;
	if (twin) {
		const beside = uncommitted.length
			? ` (${uncommittedText(uncommitted)})`
			: "";
		throw twin === ORIGINAL_NAME
			? new VersionRefused(
					`${folder} has committed the original's very code: commit a change first${beside}`,
					[],
				)
			: new VersionRefused(
					`${folder} has committed the very code of ${twin}${beside}: one code, measured under two names`,
					[`gbench try ${twin}`],
					twin,
				);
	}
	const numbers = versions.map(({ name }) =>
		Number(/^v(\d+)$/.exec(name)?.[1] ?? 0),
	);
	// T51: the first version tried is v1, the original keeping its own name
	const name = `v${Math.max(0, ...numbers) + 1}`;
	records.versions.put({
		name,
		commit,
		ref,
		worktree: folder,
		why: subjectOf(repoRoot, commit),
		original: false,
	});
	holdCommit(repoRoot, projectIdOf(records), name, commit);
	return versionNamed(at, name);
}

/** The project in the names the bench gives in its repository: its records' folder. */
const projectIdOf = ({ project }: Pick<Records, "project">): string =>
	basename(project.recordsFolder);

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
		if (held.worktree.startsWith(at.records.project.recordsFolder))
			removeWorktree(repoRoot, held.worktree);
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
	at.records.versions.put({
		name: ORIGINAL_NAME,
		ref,
		commit,
		worktree,
		original: true,
	});
	return at.records.versions.get(ORIGINAL_NAME) as VersionRecord;
}

/** Its server up with the store hook, reused when it answers; installed and given its copies first. */
export async function serve(
	at: VersionsAt,
	name: string,
	{
		hook,
		readyLimitS = READY_LIMIT_DEFAULT_S,
	}: { hook: VersionHook; readyLimitS?: number },
): Promise<Served> {
	const version = versionNamed(at, name);
	const repoRoot = repoRootOf(at.folder);
	const place = projectPlaceOf(at.folder);
	const say = (line: string) => {
		if (at.notes?.includes(line)) return;
		at.notes?.push(line);
		at.say?.(line);
	};
	at.source ??= copySourceOf(place.config, place.folder);
	return serveVersion(at.records, version, {
		config: place.config,
		source: at.source,
		repoRoot,
		say,
		inRepo: relative(repoRoot, place.folder).replaceAll("\\", "/"),
		logsFolder: versionLogsOf(at.records),
		installLimitMs: INSTALL_LIMIT_S * 1000,
		readyLimitMs: readyLimitS * 1000,
		hook,
	});
}

/** The folder a version's server runs in: the project's place inside the worktree it is served from. */
export function versionServedFolder(at: VersionsAt, name: string): string {
	const inRepo = relative(
		repoRootOf(at.folder),
		projectPlaceOf(at.folder).folder,
	);
	return join(runFolderOf(at.records, versionNamed(at, name)), inRepo);
}

/** What puts a commit's packages in the bench's copy, as a line says it; or why nothing can. */
export function packagesOf(
	folder: string,
	commit: string,
): { installs?: string; lacking?: string } {
	const place = projectPlaceOf(folder);
	const repoRoot = repoRootOf(folder);
	const { install, ...needed } = packagesInCommit(place.config, {
		repoRoot,
		commit,
		inRepo: relative(repoRoot, place.folder).replaceAll("\\", "/"),
	});
	return install ? { installs: installText(install) } : needed;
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

/** The added version whose commit is the nearest ancestor; one the original already holds shows nothing. */
function parentOf(
	repoRoot: string,
	version: VersionRecord,
	byAdded: VersionRecord[],
	original: string,
): VersionRecord | undefined {
	const added = byAdded.filter((each) => !each.original);
	// two at one commit: the one added later was branched from the other
	const before = added.slice(0, added.indexOf(version));
	return commitsOver(repoRoot, version.commit, original).flatMap(
		(commit, depth) =>
			(depth ? added : before).filter((each) =>
				isSameCommit(each.commit, commit),
			),
	)[0];
}

/** The version a version was made from, as git shows it, over the original it is measured from. */
export function parentNameOf(
	at: VersionsAt,
	name: string,
	original: string,
): string | undefined {
	const versions = at.records.versions
		.list()
		.sort((one, other) =>
			one.original !== other.original
				? Number(other.original) - Number(one.original)
				: one.added.localeCompare(other.added),
		);
	const version = versions.find((each) => each.name === name);
	return version && !version.original
		? parentOf(repoRootOf(at.folder), version, versions, original)?.name
		: undefined;
}

/** Where the versions' installs and servers log. */
export const versionLogsOf = ({ project }: Pick<Records, "project">): string =>
	join(project.recordsFolder, "versions", "logs");

/** The worktrees of the person's repository that the bench made under its own home, those there are. */
function versionFoldersOf({ project }: Pick<Records, "project">): string[] {
	const folder = join(project.recordsFolder, "versions");
	return existsSync(folder)
		? readdirSync(folder)
				.map((name) => join(folder, name))
				.filter(isCheckout)
		: [];
}

/** A worktree of the bench's own that went, and the bytes it held. */
interface DroppedFolder {
	path: string;
	bytes: number;
}

/**
 * T59a: the bench's worktrees unused since `before` that serve no version `needed` (an unfinished experiment's) and run
 * no server, removed; the next replay of one of their versions makes its worktree again. None outside a repository.
 */
export function dropUnusedFolders(
	at: VersionsAt,
	before: number,
	needed: ReadonlySet<string>,
): DroppedFolder[] {
	const { records } = at;
	const repoRoot = toplevelOf(at.folder);
	const versions = records.versions.list();
	return versionFoldersOf(records).flatMap((path) => {
		const served = versions.filter(
			(each) => resolve(runFolderOf(records, each)) === resolve(path),
		);
		const isInUse = served.some(
			(each) =>
				needed.has(each.name) ||
				(each.pid !== undefined && processIsAlive(each.pid)),
		);
		const used = lastServedOf(records, path) ?? statSync(path).mtimeMs;
		if (isInUse || used > before) return [];
		const bytes = sizeOnDisk(path);
		removeBenchWorktree(repoRoot, path);
		return [{ path, bytes }];
	});
}

/** T63: a `versions` folder no bench serves from (a gather's copy, a home dropped), gone whole with its worktrees and
 * their installs, git making them again; its links unlinked, never followed. The bytes it held. */
export function dropVersionsFolder(folder: string): number {
	const bytes = sizeOnDisk(folder);
	if (existsSync(folder)) removeBenchWorktree(undefined, folder);
	return bytes;
}

/** `purge --all`: every worktree of the bench's own removed, their servers stopped first. */
export async function removeFolders(at: VersionsAt): Promise<DroppedFolder[]> {
	await stop(at, "all");
	return dropUnusedFolders(at, Number.POSITIVE_INFINITY, new Set());
}

export function versionNamed(at: VersionsAt, name: string): VersionRecord {
	if (name === ORIGINAL_NAME) return originalOf(at);
	const version = at.records.versions.get(name);
	if (!version) throw new VersionRefused(`no version ${name}`, ["gbench show"]);
	return version;
}

/** The keys a graph's replay requires of a recorded run (`replay.<graph>.requires`, `configurable.<key>`); none without gbench.json. */
export function replayRequiresOf(folder: string, graph: string): string[] {
	return projectPlaceOf(folder).config.replay?.[graph]?.requires ?? [];
}
