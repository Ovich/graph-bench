// The project's own scripts beside its records (node-replay FIX6 S-3): the readers a comparison reads samples by, and the
// checks a programmatic criterion runs. Their folders are named wherever the agent writes one: the draft, the rubric
// step, a comparison.
import { join } from "node:path";

export const readersFolderOf = (recordsFolder: string): string =>
	join(recordsFolder, "readers");

export const checksFolderOf = (recordsFolder: string): string =>
	join(recordsFolder, "checks");

/** `readers: <path>` and `checks: <path>`, one line each. */
export const scriptFolderLines = (recordsFolder: string): string[] => [
	`readers: ${readersFolderOf(recordsFolder)}`,
	`checks: ${checksFolderOf(recordsFolder)}`,
];
