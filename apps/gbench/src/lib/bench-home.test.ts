import { afterEach, expect, test } from "bun:test";
import { homedir } from "node:os";
import { join } from "node:path";
import { benchHomeOf } from "./bench-home";

const saved = process.env.GBENCH_HOME;
afterEach(() => {
	if (saved === undefined) delete process.env.GBENCH_HOME;
	else process.env.GBENCH_HOME = saved;
});

test("the bench home is ~/.graph-bench unless GBENCH_HOME names one", () => {
	delete process.env.GBENCH_HOME;
	expect(benchHomeOf()).toBe(join(homedir(), ".graph-bench"));
	process.env.GBENCH_HOME = join(homedir(), ".graph-bench-test");
	expect(benchHomeOf()).toBe(join(homedir(), ".graph-bench-test"));
});

test("a caller's own user home wins over GBENCH_HOME", () => {
	process.env.GBENCH_HOME = "/elsewhere";
	expect(benchHomeOf("/tmp/h")).toBe(join("/tmp/h", ".graph-bench"));
});
