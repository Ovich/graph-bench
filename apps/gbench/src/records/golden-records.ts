// The project's golden set as stored (golden-set): `golden/set.json` beside the records, the person's ok on it as it was,
// and the runs of its judges, `golden/runs.json`. Plain files: the instance writes them, as it writes judges' files.
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	readFileSync,
	renameSync,
	writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { GoldenSample, GoldenSet } from "@graph-bench/contracts";

/** The set's folder: `golden/` in the project's folder of the bench's home. */
export const goldenFolderOf = (recordsFolder: string): string =>
	join(recordsFolder, "golden");
export const setPathOf = (recordsFolder: string) =>
	join(goldenFolderOf(recordsFolder), "set.json");
export const runsPathOf = (recordsFolder: string) =>
	join(goldenFolderOf(recordsFolder), "runs.json");

export const fingerprintOf = (samples: readonly GoldenSample[]): string =>
	createHash("sha256")
		.update(JSON.stringify(samples))
		.digest("hex")
		.slice(0, 12);

export function writeJson(path: string, value: unknown): void {
	mkdirSync(dirname(path), { recursive: true });
	const temp = `${path}.tmp`;
	writeFileSync(temp, `${JSON.stringify(value, null, "\t")}\n`);
	renameSync(temp, path);
}

export const readJson = <Value>(path: string): Value | undefined =>
	existsSync(path)
		? (JSON.parse(readFileSync(path, "utf8")) as Value)
		: undefined;

/** The set as stored; none before the first sample. */
export const goldenSetOf = (recordsFolder: string): GoldenSet | undefined =>
	readJson<GoldenSet>(setPathOf(recordsFolder));

/** Whether the person's ok stands on the set as it is now. */
export const isApproved = (set: GoldenSet | undefined): boolean =>
	Boolean(set?.ok && set.ok.fingerprint === set.fingerprint);
