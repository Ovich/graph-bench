// The command that runs this program again: the binary itself once compiled, else bun and the entry.
import { existsSync } from "node:fs";
import { join } from "node:path";

export const isCompiled = (): boolean =>
	Bun.main.includes("$bunfs") || Bun.main.includes("~BUN");

/** The entry from the source, whatever started this process (a test runner too); else what bun ran. */
const entry = (): string => {
	const source = join(import.meta.dir, "..", "main.ts");
	return existsSync(source) ? source : Bun.main;
};

export function selfCommand(): string[] {
	return isCompiled() ? [process.execPath] : [process.execPath, entry()];
}
