// The bench's own folder (#1242 follow-up): `~/.graph-bench`, or `GBENCH_HOME` when set, so our own tests and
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
