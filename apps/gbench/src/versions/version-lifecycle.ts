// A version's life: a commit of the folder the agent works in, or the pinned original; held, served, stopped. What is edited
// there since changes nothing: the bench replays the commit from a worktree of its own.
import { existsSync, readdirSync } from "node:fs";
import { basename, join, relative } from "node:path";
import type { VersionDiff } from "@graph-bench/contracts";
import { plural } from "../lib/plural";
import type { VerbContext } from "../lib/verb-handler";
import type { Records, VersionRecord } from "../records";
import {
	INSTALL_LIMIT_S,
	ORIGINAL_NAME,
	READY_LIMIT_DEFAULT_S,
} from "./consts";
import { type CopySource, copySourceOf } from "./copied-files";
import { projectPlaceOf } from "./project-config";
import {
	changesBetween,
	checkoutOf,
	codeOf,
	commitOf,
	commitsOver,
	diffBetween,
	holdCommit,
	isCheckout,
	isSameCommit,
	removeWorktree,
	repoRootOf,
	subjectOf,
	uncommittedIn,
	worktreeRootOf,
} from "./version-git";
import { VersionRefused } from "./version-refused";
import {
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
	const original = originalOf(at);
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
		Number(/^v(\d+)$/.exec(name)?.[1] ?? 1),
	);
	const name = `v${Math.max(1, ...numbers) + 1}`;
	records.versions.put({
		name,
		commit,
		ref,
		worktree: folder,
		why: subjectOf(repoRoot, commit),
		original: false,
		changes: changesBetween(repoRoot, original.commit, commit),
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
		changes: [],
	});
	for (const version of at.records.versions.list())
		if (!version.original)
			at.records.versions.put({
				...version,
				changes: changesBetween(repoRoot, commit, version.commit),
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
	const place = projectPlaceOf(at.folder);
	const say = (line: string) => {
		if (at.notes?.includes(line)) return;
		at.notes?.push(line);
		at.say?.(line);
	};
	at.source ??= copySourceOf(place.config, place.folder, repoRoot, say);
	return serveVersion(at.records, version, {
		config: place.config,
		source: at.source,
		repoRoot,
		say,
		inRepo: relative(repoRoot, place.folder).replaceAll("\\", "/"),
		logsFolder: versionLogsOf(at.records),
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

/** The version a version was made from, as git shows it, the original aside. */
export function parentNameOf(at: VersionsAt, name: string): string | undefined {
	const versions = at.records.versions
		.list()
		.sort((one, other) =>
			one.original !== other.original
				? Number(other.original) - Number(one.original)
				: one.added.localeCompare(other.added),
		);
	const version = versions.find((each) => each.name === name);
	return version && !version.original
		? parentOf(repoRootOf(at.folder), version, versions)?.name
		: undefined;
}

/** Where the versions' installs and servers log. */
export const versionLogsOf = ({ project }: Pick<Records, "project">): string =>
	join(project.recordsFolder, "versions", "logs");

/** The worktrees of the person's repository that the bench made under its own home, those there are. */
export function versionFoldersOf({
	project,
}: Pick<Records, "project">): string[] {
	const folder = join(project.recordsFolder, "versions");
	return existsSync(folder)
		? readdirSync(folder)
				.map((name) => join(folder, name))
				.filter(isCheckout)
		: [];
}

export function versionNamed(at: VersionsAt, name: string): VersionRecord {
	if (name === ORIGINAL_NAME) return originalOf(at);
	const version = at.records.versions.get(name);
	if (!version) throw new VersionRefused(`no version ${name}`, ["gbench show"]);
	return version;
}

/** A version's code against the original's, file by file with its counts; the original against itself has none. */
export function versionDiffOf(
	records: Pick<Records, "versions" | "project">,
	name: string,
): VersionDiff | undefined {
	const version = records.versions.get(name);
	const original = records.versions.list().find((each) => each.original);
	if (!version || !original) return undefined;
	if (version.original)
		return { version: name, against: original.name, files: [] };
	const { files, cut } = diffBetween(
		records.project.folder,
		original.commit,
		version.commit,
	);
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
