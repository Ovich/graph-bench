// tools/scratch-home.test.ts's own fixture: a test that leaves GBENCH_HOME unset, which the preload's guard fails; it
// runs only when that test starts it.
import { test } from "bun:test";

test.skipIf(process.env.GBENCH_HOME_GUARD_SELFTEST !== "1")(
	"a test that leaves no bench home of its own",
	() => {
		delete process.env.GBENCH_HOME;
	},
);
