// The command that runs this program again: the binary itself once compiled, else bun and the entry.

export const isCompiled = (): boolean =>
	Bun.main.includes("$bunfs") || Bun.main.includes("~BUN");

export function selfCommand(): string[] {
	return isCompiled() ? [process.execPath] : [process.execPath, Bun.main];
}
