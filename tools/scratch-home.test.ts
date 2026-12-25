// tools/scratch-home.mjs (C3-1): a test run, and what it starts, never runs in the person's ~/.graph-bench.
import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
	homeOfThisWorker,
	isOwnBenchHome,
	ownHomeRefusal,
	scratchBenchHomeForThisProcess,
} from "./scratch-home.mjs";

const user = resolve("/users/someone");

test("unset, GBENCH_HOME becomes a scratch folder, never the person's own", () => {
	const environment: Record<string, string | undefined> = {};
	const home = scratchBenchHomeForThisProcess(environment, user);
	expect(environment.GBENCH_HOME).toBe(home);
	expect(isOwnBenchHome(home, user)).toBe(false);
	expect(ownHomeRefusal(environment, user)).toBeUndefined();
});

test("GBENCH_HOME naming the person's own home is refused; unset is said", () => {
	const own = join(user, ".graph-bench");
	expect(() =>
		scratchBenchHomeForThisProcess({ GBENCH_HOME: own }, user),
	).toThrow("names the person's own bench home");
	expect(ownHomeRefusal({}, user)).toContain("GBENCH_HOME is unset");
	expect(ownHomeRefusal({ GBENCH_HOME: join(user, "x") }, user)).toBe(
		undefined,
	);
});

test("each of several workers has a home of its own under the run's, and what it starts keeps it", () => {
	const homeIn = (environment: Record<string, string | undefined>) =>
		environment.GBENCH_HOME;
	const run = { GBENCH_HOME: join(user, "scratch") };
	const [first, second, alone] = [{ ...run }, { ...run }, { ...run }];
	homeOfThisWorker("1", first);
	homeOfThisWorker("2", second);
	homeOfThisWorker(undefined, alone);
	expect(homeIn(first)).toBe(join(user, "scratch", "w1"));
	expect(homeIn(second)).toBe(join(user, "scratch", "w2"));
	expect(homeIn(alone)).toBe(run.GBENCH_HOME);
	homeOfThisWorker("1", first);
	expect(homeIn(first)).toBe(join(user, "scratch", "w1"));
});

test("this test run itself has a scratch home (the preload's), and a test leaving none fails", () => {
	expect(process.env.GBENCH_HOME).toBeTruthy();
	expect(isOwnBenchHome(process.env.GBENCH_HOME as string)).toBe(false);
	const { GBENCH_HOME: _home, ...shell } = process.env;
	const ran = spawnSync(
		process.execPath,
		["test", resolve(import.meta.dir, "fixtures/leaves-no-home.test.ts")],
		{
			cwd: resolve(import.meta.dir, ".."),
			env: { ...shell, GBENCH_HOME_GUARD_SELFTEST: "1" },
			encoding: "utf8",
			timeout: 60_000,
			windowsHide: true,
		},
	);
	expect(ran.status).not.toBe(0);
	expect(`${ran.stdout}${ran.stderr}`).toContain("GBENCH_HOME is unset");
	expect(homedir()).toBeTruthy();
});
