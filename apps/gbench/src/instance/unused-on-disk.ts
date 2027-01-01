// T59a, T63: what the bench keeps on the disk is bounded. At each start the copies of the records whose time is up go (a
// gather's after 30 days, an upgrade's after 90), the copies lose what git makes again, the versions' worktrees go unused
// for 2 days, their experiment finished or not (the next replay makes them again), and, after 14, the replays' seeds no
// unfinished experiment needs; what went is said once, with the space it
// freed, by the first brief, doctor or page to read next. `projects` says what goes and when, by the same rules.
import { readdirSync, statSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { COPIES_KEPT_DAYS, type ProjectGoes } from "@graph-bench/contracts";
import { Experiment } from "../experiment";
import { sizeWords } from "../lib/size-words";
import { Records } from "../records";
import { Versions } from "../versions";
import type { InstanceContext } from "./verb-routes";

/** How long a version's worktree is kept unused: with its install, as large as the person's own checkout. */
const WORKTREES_KEPT_DAYS = 2;
/** How long a replay's seed no unfinished experiment needs is kept. */
const SEEDS_KEPT_DAYS = 14;
const DAY_MS = 86_400_000;

export function dropUnusedOnDisk(context: InstanceContext): void {
	const { records, clock } = context;
	const { recordsFolder } = records.project;
	const now = clock();
	const daysAgo = (days: number) => now.getTime() - days * DAY_MS;
	const unfinished = records.experiments
		.list()
		.filter((each) => each.state !== "ended");
	const worktrees = Versions.dropUnusedFolders(
		Versions.at(context),
		daysAgo(WORKTREES_KEPT_DAYS),
	);
	const expired = Records.dropExpiredCopies(recordsFolder, now);
	const freed: [string, number][] = [
		[
			`the copies gathers made ${COPIES_KEPT_DAYS.gather} days ago and more`,
			expired.gather,
		],
		[
			`the copies upgrades made ${COPIES_KEPT_DAYS.upgrade} days ago and more`,
			expired.upgrade,
		],
		[
			"the versions' worktrees and installs in the gathers' copies, made again from git",
			Records.dropRegenerableInCopies(recordsFolder, (copy) =>
				Versions.dropVersionsFolder(join(copy, "versions")),
			),
		],
		[
			`the versions' worktrees unused for ${WORKTREES_KEPT_DAYS} days (${worktrees.map(({ path }) => basename(path)).join(", ")}), made again on their next replay`,
			worktrees.reduce((sum, { bytes }) => sum + bytes, 0),
		],
		[
			`the replays' store seeds older than ${SEEDS_KEPT_DAYS} days`,
			Versions.dropOldSeeds(
				records,
				daysAgo(SEEDS_KEPT_DAYS),
				unfinished.map(({ n }) => Experiment.ownPrefix(n)),
			),
		],
	];
	const said = freed.filter(([, bytes]) => bytes > 0);
	if (said.length)
		Records.sayOnce(
			recordsFolder,
			`freed ${sizeWords(said.reduce((sum, [, bytes]) => sum + bytes, 0))} at the bench's start: ${said.map(([what, bytes]) => `${what} (${sizeWords(bytes)})`).join(", ")}`,
		);
}

/**
 * T63: what of the home `recordsFolder` goes at a start, and when, by the rules `dropUnusedOnDisk` drops by; read-only,
 * no project opened. A worktree's last use is its last serve, else its folder's last write.
 */
export function goesAt(recordsFolder: string): ProjectGoes {
	const usedAt = Records.worktreeUsesAt(recordsFolder);
	const versions = join(recordsFolder, "versions");
	let folders: string[] = [];
	try {
		folders = readdirSync(versions)
			.map((name) => join(versions, name))
			.filter(Versions.isCheckout);
	} catch {
		// no versions yet
	}
	const lastUses = folders.map(
		(path) =>
			[...usedAt].find(([used]) => resolve(used) === resolve(path))?.[1] ??
			statSync(path).mtimeMs,
	);
	return {
		worktrees: folders.length,
		unusedDays: WORKTREES_KEPT_DAYS,
		firstAt: lastUses.length
			? new Date(
					Math.min(...lastUses) + WORKTREES_KEPT_DAYS * DAY_MS,
				).toISOString()
			: null,
		copiesUntil: Records.copiesKeptUntil(recordsFolder),
	};
}
