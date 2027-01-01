// `gbench purge exp:<n>` (T59b): experiments are the person's work, never purged by age; only this or `purge --all` removes one. Its
// rows (records/experiments-records.ts deleteExperiment), then the files of its own: its comparisons' hand-outs, the
// seeds its replays left, and its report when no other experiment kept writes beside the same file.
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { Compare } from "../compare";
import type { Records } from "../records";
import { Versions } from "../versions";
import { forgetKnownAnswers, knownAnswersFolder } from "./known-answers";
import { ownPrefix } from "./reading/experiment-state";
import { reportPathOf } from "./report";

interface PurgedExperiment {
	samples: number;
	comparisons: number;
	/** The files and folders removed. */
	files: string[];
}

export function purgeExperiment(records: Records, n: number): PurgedExperiment {
	const record = records.experiments.get(n);
	if (!record) return { samples: 0, comparisons: 0, files: [] };
	const report = reportPathOf(records, record);
	const reportShared = records.experiments
		.list()
		.some((other) => other.n !== n && reportPathOf(records, other) === report);
	const seeds = Versions.storeSeedsFolderOf(records);
	let seedNames: string[] = [];
	try {
		seedNames = readdirSync(seeds);
	} catch {
		// no replay of a whole graph left a seed
	}
	const files = [
		...records.comparisons
			.of(n)
			.map((comparison) =>
				Compare.comparisonFolder(records.project, comparison.n),
			),
		knownAnswersFolder(records.project, n),
		...seedNames
			.filter((name) => name.startsWith(encodeURIComponent(ownPrefix(n))))
			.map((name) => join(seeds, name)),
		...(reportShared ? [] : [report]),
	].filter((path) => existsSync(path));
	for (const path of files) rmSync(path, { recursive: true, force: true });
	forgetKnownAnswers(records, n);
	return { ...records.deleteExperiment(n), files };
}
