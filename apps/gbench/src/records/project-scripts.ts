// The project's own scripts: the readers its outputs are read through, and the checks that answer by program. Each is a file
// beside the experiment's, named by its path and seen in the project's git; a bare name is one kept in the bench's home, as
// they were before.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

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

/** A script's bytes in one word, none where there is no file: another program answers another question. */
export const scriptMarkOf = (file: string): string | undefined =>
	existsSync(file)
		? createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 8)
		: undefined;
