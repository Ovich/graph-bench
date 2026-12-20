// Every project home on this machine (index slice #1242 §4.1): the union of the instance records and the home dirs, each
// summed up read-only. Never spawns git, never opens a home for writing.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProjectEntry, ProjectsAnswer } from "@graph-bench/contracts";
import { folderSize } from "../lib/folder-size";
import { Project } from "../project";
import { Records } from "../records";

/** What a listing needs of an instance record. */
export interface ListedRecord {
	folder: string;
	repository?: string;
	port: number;
	secret: string;
	pid: number | null;
	startedAt: string | null;
}

export interface ListingDeps {
	/** Whether the recorded bench answers as this folder's (the instance's own ping, with its secret). */
	answers: (record: ListedRecord) => Promise<boolean>;
	/** A home's size on disk; the listing caches it (§4.1: at most 30 s old). */
	sizeOf?: (dir: string) => number;
	clock?: () => number;
}

const SIZE_CACHE_MS = 30_000;
const sizes = new Map<string, { bytes: number; at: number }>();

function cachedSize(dir: string, deps: ListingDeps): number {
	const now = (deps.clock ?? Date.now)();
	const kept = sizes.get(dir);
	if (kept && now - kept.at < SIZE_CACHE_MS) return kept.bytes;
	const bytes = (deps.sizeOf ?? folderSize)(dir);
	sizes.set(dir, { bytes, at: now });
	return bytes;
}

/** Forgets the cached sizes: after a purge or a delete the next listing reads the disk again. */
export function forgetSizes(): void {
	sizes.clear();
}

export const instancesFolder = (benchHome: string) =>
	join(benchHome, "instances");
export const projectsFolder = (benchHome: string) =>
	join(benchHome, "projects");

function names(dir: string): string[] {
	try {
		return readdirSync(dir);
	} catch {
		return [];
	}
}

export function readListedRecord(
	benchHome: string,
	key: string,
): ListedRecord | null {
	try {
		return JSON.parse(
			readFileSync(join(instancesFolder(benchHome), `${key}.json`), "utf8"),
		) as ListedRecord;
	} catch {
		return null;
	}
}

/** No bench can run for it: its folder is gone, and the repository whose checkouts share it. */
export const isGone = (record: ListedRecord | null): boolean =>
	record === null ||
	!(
		existsSync(record.folder) ||
		(record.repository !== undefined && existsSync(record.repository))
	);

/** Every key the machine knows: an instance record's file name or a home dir's name. */
export function projectKeys(benchHome: string): string[] {
	const fromRecords = names(instancesFolder(benchHome))
		.filter((name) => name.endsWith(".json"))
		.map((name) => name.slice(0, -".json".length));
	// a checkout's capture folder alone is its project's, not a project
	const fromHomes = names(projectsFolder(benchHome)).filter(
		(name) =>
			!name.endsWith(".deleting") &&
			names(join(projectsFolder(benchHome), name)).some(
				(held) => held !== "capture",
			),
	);
	return [...new Set([...fromRecords, ...fromHomes])].sort();
}

/** A run recorded as running or pending, with no bench to answer for it, ended some way nobody recorded: `unknown`. */
function lastRunSeen(
	last: ProjectEntry["lastRun"] | undefined,
	benchAnswers: boolean,
): ProjectEntry["lastRun"] {
	if (!last) return null;
	const unanswered = last.status === "running" || last.status === "pending";
	return unanswered && !benchAnswers ? { ...last, status: "unknown" } : last;
}

export async function projectEntry(
	benchHome: string,
	key: string,
	deps: ListingDeps,
): Promise<ProjectEntry> {
	const record = readListedRecord(benchHome, key);
	const home = join(projectsFolder(benchHome), key);
	const hasHome = existsSync(home);
	const folder = record?.folder ?? null;
	const folderGone = isGone(record);
	const summary = hasHome
		? Records.summaryAt(home)
		: { runs: 0, graphRunning: false };
	const newer = "newer" in summary;
	const answered =
		!folderGone && record !== null && record.pid !== null
			? await deps.answers(record).catch(() => false)
			: false;
	const port = record?.port ?? null;
	return {
		key,
		name: record ? Records.displayName(record.folder, record.repository) : key,
		folder,
		folderGone,
		newer,
		state: folderGone ? "gone" : answered ? "running" : "stopped",
		graphRunning: !newer && answered && summary.graphRunning,
		port,
		url: port === null ? null : `http://localhost:${port}/`,
		lastRun: newer ? null : lastRunSeen(summary.lastRun, answered),
		runs: newer ? 0 : summary.runs,
		bytes: hasHome ? cachedSize(home, deps) : 0,
		// a server is attached by langgraph.json or by URL; app only when neither (the verify's m6)
		kind: folderGone
			? null
			: (folder && !Project.isApp(folder)) || (!newer && summary.served)
				? "server"
				: "app",
	};
}

/**
 * The index's rows in a fixed order (index slice #1242): by project name, case-insensitive, then by key; of one name, the
 * repository's own first, then by their folder in it. Never by
 * state, size or last run, so a purge, a delete or a refresh never moves a row (the human: "when I purge, the order
 * changes").
 */
export function byProjectName(a: ProjectEntry, b: ProjectEntry): number {
	const byName =
		a.name.toLowerCase().localeCompare(b.name.toLowerCase()) ||
		(a.within ?? "").localeCompare(b.within ?? "");
	return byName !== 0 ? byName : a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/** Several of one name: each with its folder inside the repository, or its whole folder where another has that too. */
function toldApart(projects: ProjectEntry[]): ProjectEntry[] {
	const insideOf = ({ folder }: ProjectEntry) =>
		folder === null ? "" : Records.folderInRepository(folder);
	return [...Map.groupBy(projects, (each) => each.name.toLowerCase()).values()]
		.flatMap((alike) => {
			if (alike.length === 1) return alike;
			const insides = alike.map(insideOf);
			return alike.map((entry, at) => {
				const inside = insides[at] as string;
				const isOnlyOne = insides.filter((each) => each === inside).length < 2;
				const within = isOnlyOne ? inside : entry.folder;
				return within ? { ...entry, within } : entry;
			});
		})
		.sort(byProjectName);
}

/** The index's rows, in the fixed order of `byProjectName`; the bench home's whole size beside them. */
export async function listProjects(
	benchHome: string,
	deps: ListingDeps,
): Promise<ProjectsAnswer> {
	const projects = await Promise.all(
		projectKeys(benchHome).map((key) => projectEntry(benchHome, key, deps)),
	);
	return {
		home: benchHome,
		totalBytes: cachedSize(benchHome, deps),
		projects: toldApart(projects),
	};
}
