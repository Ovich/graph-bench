// `bun test`'s preload (bunfig.toml, apps/page/bunfig.toml): the unit and flow suites, and all they start, never carry
// the person's key from this machine's environment (tools/real-key.mjs, T142), and never run in the person's bench
// home (tools/scratch-home.mjs, C3-1): a scratch GBENCH_HOME when none is named, and a test that leaves none, or the
// person's own, fails.
import { removeRealKeyFromThisProcess } from "./real-key.mjs";
import {
	homeOfThisWorker,
	ownHomeRefusal,
	scratchBenchHomeForThisProcess,
} from "./scratch-home.mjs";

removeRealKeyFromThisProcess();
scratchBenchHomeForThisProcess();
// `bun test --parallel`: a home a worker
homeOfThisWorker(process.env.BUN_TEST_WORKER_ID);

// a test run only: the preload also runs before a plain script (`bun --preload … -e`), where hooks can't be added
const { afterEach } = await import("bun:test");
try {
	afterEach(() => {
		const refusal = ownHomeRefusal(process.env);
		if (refusal)
			throw new Error(
				`${refusal} after this test: put back the GBENCH_HOME it found (C3-1)`,
			);
	});
} catch {
	// no test runner: nothing to guard after
}
