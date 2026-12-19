// A version's life (node-replay#D2): added from a worktree or pinned from a ref, served, stopped.
import { join, relative } from "node:path";
import type { VersionDiff } from "@graph-bench/contracts";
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
	addDetachedWorktree,
	changesAgainst,
	checkoutOf,
	codeIdOf,
	commitOf,
	commitsOver,
	diffAgainst,
	isSameCommit,
	removeWorktree,
	repoRootOf,
	subjectOf,
	uncommittedIn,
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

/** A worktree as a version: the one made of this commit, or the next (`v2`, `v3`), its words the commit's own. */
export async function versionOfWorktree(
	at: VersionsAt,
	given: string,
): Promise<VersionRecord> {
	const worktree = worktreeRootOf(given);
	const checkout = checkoutOf(worktree);
	const versions = at.records.versions.list();
	const its = versions.filter((each) => each.worktree === worktree);
	const changed = uncommittedIn(
		worktree,
		its.flatMap((each) => each.copied),
	);
	if (changed.length)
		throw new VersionRefused(
			`${changed.length} ${changed.length === 1 ? "file" : "files"} not committed in ${given}: ${changed.slice(0, 5).join(", ")}${changed.length > 5 ? ", …" : ""}; commit them, the message saying what the version changes`,
			[],
		);
	const held = its.find((each) => isSameCommit(each.commit, checkout.commit));
	if (held) return held;
	const numbers = versions.map(({ name }) =>
		Number(/^v(\d+)$/.exec(name)?.[1] ?? 1),
	);
	const name = `v${Math.max(1, ...numbers) + 1}`;
	const original = originalOf(at);
	// the worktree moves on to this version: the one before it there has its replays, never served again
	for (const before of its) await stopVersion(at.records, before);
	at.records.versions.put({
		name,
		...checkout,
		worktree,
		why: subjectOf(worktree),
		original: false,
		madeWorktree: false,
		changes: changesAgainst(worktree, original.commit),
	});
	const twin = sameCodeAs(
		at,
		name,
		versions.map((each) => each.name),
	);
	if (!twin) return versionNamed(at, name);
	at.records.versions.remove(name);
	throw new VersionRefused(
		`${given} holds the very code of ${twin}: its results would be noise`,
		[`gbench show ${twin}`],
	);
}

/** The version a worktree's commit is already; none is made. */
export function versionHeldIn(
	{ records }: VersionsAt,
	given: string,
): VersionRecord | undefined {
	const worktree = worktreeRootOf(given);
	const { commit } = checkoutOf(worktree);
	return records.versions
		.list()
		.find(
			(each) => each.worktree === worktree && isSameCommit(each.commit, commit),
		);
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
			[],
		);
	if (!holdsItsCode(at.records, version))
		throw new VersionRefused(
			`${name}'s worktree holds a later version's code: its samples stay, none is added`,
			["gbench show"],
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

/** Its worktree is on disk, and no version added later took it over. */
const holdsItsCode = (
	records: Pick<Records, "versions">,
	version: VersionRecord,
): boolean =>
	!isWorktreeGone(version) &&
	!records.versions
		.list()
		.some(
			(each) =>
				each.worktree === version.worktree && each.added > version.added,
		);

/** The versions that can be served: their worktrees on disk with their code (node-replay FIX5). */
export const presentVersionsOf = (
	records: Pick<Records, "versions">,
): VersionRecord[] =>
	records.versions.list().filter((each) => holdsItsCode(records, each));

const codeKeyOf = ({ name, commit }: VersionRecord) =>
	`version_code:${name}:${commit}`;

/** A version's code in one word: the one its samples are of, else its worktree's. */
const codeOf = (
	at: VersionsAt,
	repoRoot: string,
	version: VersionRecord,
): string =>
	at.records.meta.get(codeKeyOf(version)) ?? codeIdOf(repoRoot, version);

/** The version among `names` that holds the very code of `name`. */
function sameCodeAs(
	at: VersionsAt,
	name: string,
	names: readonly string[],
): string | undefined {
	const repoRoot = repoRootOf(at.folder);
	const code = codeOf(at, repoRoot, versionNamed(at, name));
	return names.find(
		(each) =>
			each !== name && codeOf(at, repoRoot, versionNamed(at, each)) === code,
	);
}

/**
 * The code of a version's samples, fixed by its first one in an experiment: refused once its worktree holds another, so
 * samples of two codes never count as one version. Asked before a round sends, and again after it.
 */
export function holdCode(at: VersionsAt, name: string): void {
	const version = versionNamed(at, name);
	const code = codeIdOf(repoRootOf(at.folder), version);
	const key = codeKeyOf(version);
	const held = at.records.meta.get(key);
	if (held === code) return;
	if (!held || !at.records.samples.isReplayed(name, version.commit)) {
		at.records.meta.set(key, code);
		return;
	}
	throw new VersionRefused(
		`${name}'s worktree holds other code than its replays are of: commit it, and it is the next version`,
		[`gbench try ${version.worktree}`],
	);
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

export function versionNamed(at: VersionsAt, name: string): VersionRecord {
	if (name === ORIGINAL_NAME) return originalOf(at);
	const version = at.records.versions.get(name);
	if (!version) throw new VersionRefused(`no version ${name}`, ["gbench show"]);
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
	// its worktree gone, or another version's now: the counts kept at its add are all there is
	if (version.original || !holdsItsCode(records, version))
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
