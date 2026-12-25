// Our tests and their tools never run in the person's bench home (~/.graph-bench): each entry point (the `bun test`
// preload, tools/e2e.mjs, tools/capped-run.mjs) gives its process a scratch GBENCH_HOME when none is named, and refuses
// one naming the person's own. A test that ran with none wrote the hook files there and pruned the folder the person's
// running bench had just written, the hook its next version server was to load (C3-1).
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";

/** The person's own bench home: `.graph-bench` in their user home. */
const ownBenchHome = (userHome = homedir()) => join(userHome, ".graph-bench");

/**
 * Whether `home` is the person's own bench home (letter case aside on Windows).
 * @param {string} home
 * @param {string} [userHome]
 */
export function isOwnBenchHome(home, userHome = homedir()) {
	const named = resolve(home);
	const own = resolve(ownBenchHome(userHome));
	return process.platform === "win32"
		? named.toLowerCase() === own.toLowerCase()
		: named === own;
}

/**
 * Why `environment` would run in the person's bench home: GBENCH_HOME unset or naming it; undefined when it is a scratch one.
 * @param {Record<string, string | undefined>} environment
 * @param {string} [userHome]
 */
export function ownHomeRefusal(environment, userHome = homedir()) {
	const named = environment.GBENCH_HOME;
	if (!named)
		return "GBENCH_HOME is unset: the bench home is the person's own ~/.graph-bench";
	return isOwnBenchHome(named, userHome)
		? `GBENCH_HOME names the person's own bench home (${named})`
		: undefined;
}

/**
 * GBENCH_HOME a scratch folder for this process and all it starts, made when none is named and removed at its exit;
 * throws for one naming the person's own. The home it runs in.
 * @param {Record<string, string | undefined>} [environment]
 * @param {string} [userHome]
 */
export function scratchBenchHomeForThisProcess(
	environment = process.env,
	userHome = homedir(),
) {
	if (!environment.GBENCH_HOME) {
		const scratch = mkdtempSync(join(tmpdir(), "gbench-test-home-"));
		environment.GBENCH_HOME = join(scratch, ".graph-bench");
		process.once("exit", () => {
			try {
				rmSync(scratch, { recursive: true, force: true });
			} catch {
				// a file a child still holds (Windows): the temp folder's own clean-up takes it
			}
		});
	}
	const refusal = ownHomeRefusal(environment, userHome);
	if (refusal)
		throw new Error(`${refusal}: tests and their tools never run there`);
	return environment.GBENCH_HOME;
}

/**
 * A bench home of its own for one of several test workers side by side, under the run's: two never write, nor prune, the
 * same hook files and instance records (C3-1). What a worker starts carries it on as it is.
 * @param {string | undefined} worker the runner's number for it; none: a run on one process, its home as named
 * @param {Record<string, string | undefined>} [environment]
 */
export function homeOfThisWorker(worker, environment = process.env) {
	if (!worker || environment.GBENCH_TEST_WORKER === worker) return;
	environment.GBENCH_TEST_WORKER = worker;
	environment.GBENCH_HOME = join(environment.GBENCH_HOME ?? "", `w${worker}`);
}
