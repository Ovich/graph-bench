// The page's thread reads the environment as its starter has it, not as the process was born with it: one bench home
// for both sides of the seam (page-apart#D3).
import { expect, test } from "bun:test";
import type { InstanceState } from "@graph-bench/contracts";
import { useScratchBenchHome } from "../lib/bench-home.fixture";
import { benchNow, threadServed } from "./thread.fixture";

const home = useScratchBenchHome();

test("a bench home named after the process began is the one the page's thread reads", async () => {
	const { at, folder, records } = await threadServed();
	records.now.keepBench(benchNow(folder));
	const state = (await (
		await fetch(`${at}/api/state`)
	).json()) as InstanceState;
	expect(state.home).toBe(home);
});
