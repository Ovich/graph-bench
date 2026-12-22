// The bench's own places: its folder (#1242 follow-up), `~/.graph-bench`, or `GBENCH_HOME` when set, so our own tests and
// verifiers keep their records in one folder of their own (`~/.graph-bench-test`) and never in the human's.
import { homedir } from "node:os";
import { join, relative, resolve } from "node:path";

/**
 * The folder holding `projects/`, `instances/` and the hub's record. A caller that names a user home (a test's
 * temporary home) gets `<home>/.graph-bench`; otherwise `GBENCH_HOME`, else `~/.graph-bench`.
 */
export function benchHomeOf(userHome?: string): string {
	if (userHome !== undefined) return join(userHome, ".graph-bench");
	const named = process.env.GBENCH_HOME;
	return named ? named : join(homedir(), ".graph-bench");
}

/** The person's own home, the one every address and page speaks of unless another is named. */
export const isOwnHome = (benchHome: string, userHome = homedir()): boolean =>
	relative(resolve(benchHome), join(userHome, ".graph-bench")) === "";

/** The index's port: 4174, or `GBENCH_PORT` (the hub's alone; the benches keep their own range). */
const DEFAULT_HUB_PORT = 4174;

export function hubPort(
	env: Record<string, string | undefined> = process.env,
): number {
	const asked = Number.parseInt(env.GBENCH_PORT ?? "", 10);
	return Number.isInteger(asked) && asked > 0 && asked < 65536
		? asked
		: DEFAULT_HUB_PORT;
}

export const hubUrlOf = (port: number) => `http://localhost:${port}/`;

/** A project's page by way of the index at `hubUrl`, by the project's key: the index starts its bench first. */
export const openUrlAt = (hubUrl: string, key: string): string =>
	`${hubUrl}open/${key}`;
