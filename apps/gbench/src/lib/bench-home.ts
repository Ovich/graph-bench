// The bench's own folder (#1242 follow-up): `~/.graph-bench`, or `GBENCH_HOME` when set, so our own tests and
// verifiers keep their records in one folder of their own (`~/.graph-bench-test`) and never in the person's.
import { homedir } from "node:os";
import { join } from "node:path";

/**
 * The folder holding `projects/`, `instances/` and the hub's record. A caller that names a user home (a test's
 * temporary home) gets `<home>/.graph-bench`; otherwise `GBENCH_HOME`, else `~/.graph-bench`.
 */
export function benchHomeOf(userHome?: string): string {
	if (userHome !== undefined) return join(userHome, ".graph-bench");
	const named = process.env.GBENCH_HOME;
	return named ? named : join(homedir(), ".graph-bench");
}
