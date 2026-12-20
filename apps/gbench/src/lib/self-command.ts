// The command that runs this program again: the binary itself once compiled, else bun and the entry.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

export const isCompiled = (): boolean =>
	Bun.main.includes("$bunfs") || Bun.main.includes("~BUN");

/** The entry from the source, whatever started this process (a test runner too); else what bun ran. */
const entry = (): string => {
	const source = join(import.meta.dir, "..", "main.ts");
	return existsSync(source) ? source : Bun.main;
};

/** Bun reads the working folder's `.env` into its process by itself: the project's variables are its server's, never gbench's. The binary is built without it. */
export const NO_ENV_FILE = "--no-env-file";

export function selfCommand(): string[] {
	return isCompiled()
		? [process.execPath]
		: [process.execPath, NO_ENV_FILE, entry()];
}

/** Run from source without the flag in a folder with an env file: its variables are in this process already. */
export const tookEnvFile = (folder: string): boolean =>
	!isCompiled() &&
	!process.execArgv.includes(NO_ENV_FILE) &&
	readdirSync(folder).some((name) => /^\.env(\.|$)/.test(name));
