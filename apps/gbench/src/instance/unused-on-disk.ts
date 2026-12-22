// T59a: what the bench keeps on the disk is bounded. At each start the copies a gather made 30 days ago go, and, unused
// for 14 days, the versions' worktrees and the replays' seeds no unfinished experiment needs; what went is said once,
// with the space it freed, by the first brief, doctor or page to read next.
import { basename } from "node:path";
import { Experiment } from "../experiment";
import { sizeWords } from "../lib/size-words";
import { Records } from "../records";
import { Versions } from "../versions";
import type { InstanceContext } from "./verb-routes";

/** How long a version's worktree, or a replay's seed, no unfinished experiment needs is kept unused. */
const UNUSED_KEPT_DAYS = 14;
const DAY_MS = 86_400_000;

export function dropUnusedOnDisk(context: InstanceContext): void {
	const { records, clock } = context;
	const { recordsFolder } = records.project;
	const now = clock();
	const before = now.getTime() - UNUSED_KEPT_DAYS * DAY_MS;
	const unfinished = records.experiments
		.list()
		.filter((each) => each.state !== "ended");
	const worktrees = Versions.dropUnusedFolders(
		Versions.at(context),
		before,
		new Set(unfinished.flatMap((each) => each.setup.versions)),
	);
	const freed: [string, number][] = [
		[
			"the copies gathers made 30 days ago and more",
			Records.dropOldCheckoutCopies(recordsFolder, now),
		],
		[
			`the versions' worktrees unused for ${UNUSED_KEPT_DAYS} days (${worktrees.map(({ path }) => basename(path)).join(", ")}), made again on their next replay`,
			worktrees.reduce((sum, { bytes }) => sum + bytes, 0),
		],
		[
			`the replays' store seeds older than ${UNUSED_KEPT_DAYS} days`,
			Versions.dropOldSeeds(
				records,
				before,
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
