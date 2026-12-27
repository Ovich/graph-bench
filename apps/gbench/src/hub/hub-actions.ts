// What the index does besides listing (index slice #1242 §4.2, §4.3, §4.5): open a project (its opening page, then its
// bench started by the page's POST, T98), relay a purge to each project's own bench, delete a dead home. Only benches write records; the hub only
// removes a home no bench can ever run in.
import { existsSync, renameSync, rmSync } from "node:fs";
import { join } from "node:path";
import type {
	OpeningProject,
	OpenState,
	PurgeOlderAnswer,
	PurgeOlderData,
	PurgeOlderResult,
	VerbAnswer,
} from "@graph-bench/contracts";
import { OPEN_AT_PARAM } from "@graph-bench/contracts";
import {
	InstanceBusy,
	InstanceSending,
	InstanceTooNew,
	InstanceUpgrading,
} from "../instance";
import { folderSize } from "../lib/folder-size";
import { parseOlderThan } from "../lib/older-than";
import { Records, RecordsTooNew } from "../records";
import { runningExperimentOf } from "./experiments";
import {
	forgetSizes,
	instancesFolder,
	isGone,
	type ListedRecord,
	type ListingDeps,
	listProjects,
	projectKeys,
	projectsFolder,
	readListedRecord,
} from "./projects";

export interface ActionDeps extends ListingDeps {
	/** Starts (or joins) the folder's bench; its page's URL. Throws InstanceBusy, InstanceTooNew, RecordsTooNew. */
	start: (folder: string) => Promise<string>;
	/** The folder's `gbench purge --older-than <dur>`, through its own bench (started when needed). */
	purge: (folder: string, olderThan: string) => Promise<VerbAnswer>;
	/** The experiment under way in a project, by its key; the records' own where not given. */
	runningExperiment?: (key: string) => number | undefined;
}

type OpenOutcome =
	| { redirect: string }
	| { notFound: string }
	| { opening: Omit<OpeningProject, "limitMs"> };

/** One start of a project's bench at a time, by its key: a second tab joins it; what it came to is kept for the page. */
const openings = new Map<
	string,
	{
		since: string;
		outcome?: { url: string } | { failed: string; next?: string };
	}
>();

/** What the person does about a bench that could not start, by why; none where nothing they do helps. */
function failureOf(error: unknown): { failed: string; next?: string } {
	const failed = error instanceof Error ? error.message : String(error);
	// T12: a busy bench is waited for, never stopped
	if (error instanceof InstanceBusy || error instanceof InstanceUpgrading)
		return { failed, next: "open it again once it is done" };
	if (error instanceof InstanceTooNew)
		return {
			failed,
			next: "ask the agent working there to stop its bench, then open it again",
		};
	if (error instanceof RecordsTooNew)
		return { failed, next: "update gbench, then open it again" };
	if (error instanceof InstanceSending)
		return { failed, next: "open it again once it is done" };
	return { failed };
}

/** W-11: an experiment under way is where the page lands; it reads it only where the link has no place of its own. */
function landingOf(benchHome: string, key: string, deps: ActionDeps): string {
	const running = (
		deps.runningExperiment ??
		((each: string) => runningExperimentOf(benchHome, each))
	)(key);
	return running === undefined
		? ""
		: `?${OPEN_AT_PARAM}=${encodeURIComponent(`exp:${running}`)}`;
}

/** The bench's start, begun now or joined; never waited for here. */
function startOnce(
	benchHome: string,
	key: string,
	folder: string,
	deps: ActionDeps,
): string {
	const held = openings.get(key);
	if (held && !held.outcome) return held.since;
	const opening: NonNullable<typeof held> = { since: new Date().toISOString() };
	openings.set(key, opening);
	deps.start(folder).then(
		(url) => {
			opening.outcome = { url: `${url}${landingOf(benchHome, key, deps)}` };
		},
		(error: unknown) => {
			opening.outcome = failureOf(error);
		},
	);
	return opening.since;
}

/** A running bench: its page; a stopped one: what the opening page shows at once, its start left to the page's POST (T98). */
export async function openProject(
	benchHome: string,
	key: string,
	deps: ActionDeps,
): Promise<OpenOutcome> {
	if (!projectKeys(benchHome).includes(key))
		return { notFound: `no project ${key}` };
	// only what an open needs: the record and whether its bench answers, never the home's size or summary
	const record = readListedRecord(benchHome, key);
	if (record === null || isGone(record))
		return { redirect: `/?note=folder-gone:${encodeURIComponent(key)}` };
	const answers =
		record.pid !== null && (await deps.answers(record).catch(() => false));
	if (answers)
		return {
			redirect: `http://localhost:${record.port}/${landingOf(benchHome, key, deps)}`,
		};
	const underWay = openings.get(key);
	return {
		opening: {
			key,
			name: Records.displayName(record.folder, record.repository),
			folder: record.folder,
			since:
				underWay && !underWay.outcome
					? underWay.since
					: new Date().toISOString(),
		},
	};
}

/** `POST /api/open/:key`, the opening page's: the project's start begun, or the one under way joined; how it goes. */
export function startOpening(
	benchHome: string,
	key: string,
	deps: ActionDeps,
): OpenState {
	const record = projectKeys(benchHome).includes(key)
		? readListedRecord(benchHome, key)
		: null;
	if (record === null || isGone(record))
		return { notFound: `no project ${key} to start` };
	startOnce(benchHome, key, record.folder, deps);
	return openState(key);
}

/** How the project's start goes, from that start alone: no instance is asked (AGENTS.md rule 0f). */
export function openState(key: string): OpenState {
	const opening = openings.get(key);
	if (!opening)
		return { notFound: `no start of ${key}: open it from the index` };
	return opening.outcome ?? { starting: true, since: opening.since };
}

const firstLine = (text: string) => text.split("\n")[0] ?? text;

/** One purge per project with a live folder (or only `key`); a newer one is skipped, a failure is its row, the rest go on. */
export async function purgeOlder(
	benchHome: string,
	olderThan: string,
	key: string | undefined,
	deps: ActionDeps,
): Promise<PurgeOlderAnswer | { refused: string }> {
	if (parseOlderThan(olderThan) === null)
		return { refused: "refused: --older-than takes <n>m|h|d|w" };
	const { projects } = await listProjects(benchHome, deps);
	const chosen =
		key === undefined
			? projects.filter((entry) => !entry.folderGone)
			: projects.filter((entry) => entry.key === key);
	if (key !== undefined && chosen.length === 0)
		return { refused: `no project ${key}` };
	const results: PurgeOlderResult[] = [];
	for (const entry of chosen) {
		if (entry.newer) results.push({ key: entry.key, skipped: "newer" });
		else if (entry.folderGone || entry.folder === null)
			results.push({
				key: entry.key,
				error: "folder gone: no bench can run there; delete the home instead",
			});
		else
			try {
				const answer = await deps.purge(entry.folder, olderThan);
				results.push(
					answer.exit === 0
						? { key: entry.key, ...(answer.data as PurgeOlderData) }
						: { key: entry.key, error: firstLine(answer.text) },
				);
			} catch (error) {
				results.push({
					key: entry.key,
					error: error instanceof Error ? error.message : String(error),
				});
			}
	}
	forgetSizes();
	return { olderThan, results };
}

type DeleteOutcome = { key: string; bytesFreed: number } | { error: string };

/** Removes a home no bench can run in (no record, or its folder gone), its instance record and lock with it. */
export async function deleteHome(
	benchHome: string,
	key: string,
	deps: Pick<ListingDeps, "answers">,
): Promise<DeleteOutcome> {
	if (!projectKeys(benchHome).includes(key))
		return { error: `no project ${key}` };
	const record: ListedRecord | null = readListedRecord(benchHome, key);
	if (!isGone(record))
		return {
			error:
				"its folder exists: purge it instead; only a home whose folder is gone is deleted",
		};
	if (
		record !== null &&
		record.pid !== null &&
		(await deps.answers(record).catch(() => false))
	)
		return {
			error:
				"its bench is still running: ask the agent working there to stop it first",
		};
	const home = join(projectsFolder(benchHome), key);
	let bytesFreed = 0;
	if (existsSync(home)) {
		bytesFreed = folderSize(home);
		const deleting = `${home}.deleting`;
		try {
			renameSync(home, deleting);
		} catch (error) {
			return {
				error: `held: ${error instanceof Error ? error.message : String(error)}`,
			};
		}
		rmSync(deleting, { recursive: true, force: true });
	}
	rmSync(join(instancesFolder(benchHome), `${key}.json`), { force: true });
	rmSync(join(instancesFolder(benchHome), `${key}.lock`), { force: true });
	forgetSizes();
	return { key, bytesFreed };
}
