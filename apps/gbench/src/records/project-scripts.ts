// The project's own scripts: the readers its outputs are read through, and the checks that answer by program. Each is a file
// beside the experiment's, named by its path and seen in the project's git; a bare name is one kept in the bench's home, as
// they were before.
import { join, resolve } from "node:path";
import { scriptHash } from "../lib/script-files";

/** Where the scripts an experiment names are looked for. */
export interface ScriptPlaces {
	recordsFolder: string;
	/** The folder of the experiment's file. */
	beside?: string;
}

/** Whether a name is a file's path: `./checks/day-first.mjs`. */
export const isScriptPath = (name: string): boolean => /[\\/]/.test(name);

export const scriptFileOf = (
	{ recordsFolder, beside = recordsFolder }: ScriptPlaces,
	kind: "checks" | "readers",
	name: string,
): string =>
	isScriptPath(name)
		? resolve(beside, name)
		: join(recordsFolder, kind, `${name}.mjs`);

/** A script in one word, with the files it imports; none where there is no file: another program answers another question. */
export const scriptMarkOf = (file: string): string | undefined =>
	scriptHash(file)?.slice(0, 8);
