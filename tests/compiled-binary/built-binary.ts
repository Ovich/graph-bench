// The built binary named by GBENCH_BIN (CI's `compile` job: `GBENCH_BIN=./gbench bun test tests/compiled-binary`), run in
// a project of its own with a home of its own; each test is skipped, saying so, when it is unset.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const binary = process.env.GBENCH_BIN
	? resolve(process.env.GBENCH_BIN)
	: undefined;
export const isBuilt = binary !== undefined;
const VERB_LIMIT_MS = 60_000;
export const TEST_LIMIT_MS = 180_000;

/** The environment the binary runs with: its own home, no bench variable but what the folder plants. */
function cleanEnv(home: string): Record<string, string> {
	const env: Record<string, string> = {};
	for (const [key, value] of Object.entries(process.env))
		if (value !== undefined && !/^(GBENCH_|ANTHROPIC_)/.test(key))
			env[key] = value;
	return {
		...env,
		HOME: home,
		USERPROFILE: home,
		NO_COLOR: "1",
		GBENCH_NO_HUB: "1",
	};
}

/** A scratch project and home, and the binary run in it. */
export function scratchProject(name: string) {
	const scratch = mkdtempSync(join(tmpdir(), name));
	const home = join(scratch, "home");
	const folder = join(scratch, "project");
	mkdirSync(home, { recursive: true });
	mkdirSync(folder, { recursive: true });
	const env = cleanEnv(home);
	return {
		home,
		folder,
		gbench: async (...args: string[]) => {
			const verb = Bun.spawn([binary as string, ...args], {
				cwd: folder,
				env,
				windowsHide: true,
				timeout: VERB_LIMIT_MS,
				stdout: "pipe",
				stderr: "pipe",
			});
			const [out, err, code] = await Promise.all([
				new Response(verb.stdout).text(),
				new Response(verb.stderr).text(),
				verb.exited,
			]);
			return { code, out: `${out}${err}` };
		},
		remove: () => {
			try {
				rmSync(scratch, { recursive: true, force: true });
			} catch {
				// a file the stopped instance still held: the scratch folder is the OS temp's to clear
			}
		},
	};
}
