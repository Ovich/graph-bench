// The purge relay (index slice #1242 §4.3): each live-folder project's own bench purges; a newer one is skipped, a bench
// that cannot start is an error row, the others are done; a bad cutoff is refused.
import { expect, test } from "bun:test";
import type { PurgeOlderData, VerbAnswer } from "@graph-bench/contracts";
import { type ActionDeps, purgeOlder } from "./hub-actions";
import { forgetSizes } from "./projects";
import { testHome } from "./test-homes";

const done = (olderThan: string): VerbAnswer => {
	const data: PurgeOlderData = {
		olderThan,
		recordings: 2,
		runs: 5,
		labs: 0,
		experiments: 0,
		bytesBefore: 1000,
		bytesAfter: 400,
		notRemoved: [],
	};
	return {
		kind: "purge",
		address: "",
		data,
		truncated: false,
		next: [],
		text: "removed",
		exit: 0,
	};
};

test("relays to each bench and aggregates; newer skipped, a failing bench an error, the rest done", async () => {
	forgetSizes();
	const home = testHome();
	const alpha = home.project("alpha", { pid: 111 });
	const beta = home.project("beta", { pid: null });
	const newer = home.project("delta", { newer: true });
	const gone = home.project("gamma", { gone: true });
	const asked: string[] = [];
	const deps: ActionDeps = {
		answers: async () => false,
		start: async () => "",
		purge: async (folder, olderThan) => {
			asked.push(folder);
			if (folder === beta.folder) throw new Error("instance busy (pid 9)");
			return done(olderThan);
		},
	};
	const answer = await purgeOlder(home.benchHome, "36h", undefined, deps);
	if ("refused" in answer) throw new Error(answer.refused);
	const byKey = Object.fromEntries(answer.results.map((r) => [r.key, r]));
	expect(byKey[alpha.key]).toMatchObject({ recordings: 2, bytesAfter: 400 });
	expect(byKey[beta.key]).toEqual({
		key: beta.key,
		error: "instance busy (pid 9)",
	});
	expect(byKey[newer.key]).toEqual({ key: newer.key, skipped: "newer" });
	expect(byKey[gone.key]).toBeUndefined();
	expect(asked.sort()).toEqual([alpha.folder, beta.folder].sort());
});

test("one project by key; a bad cutoff and an unknown key are refused", async () => {
	forgetSizes();
	const home = testHome();
	const alpha = home.project("alpha");
	home.project("beta");
	const asked: string[] = [];
	const deps: ActionDeps = {
		answers: async () => false,
		start: async () => "",
		purge: async (folder, olderThan) => {
			asked.push(folder);
			return done(olderThan);
		},
	};
	const one = await purgeOlder(home.benchHome, "1d", alpha.key, deps);
	expect("results" in one && one.results.map((r) => r.key)).toEqual([
		alpha.key,
	]);
	expect(asked).toEqual([alpha.folder]);
	expect(await purgeOlder(home.benchHome, "1y", undefined, deps)).toEqual({
		refused: "refused: --older-than takes <n>m|h|d|w",
	});
	expect(await purgeOlder(home.benchHome, "1d", "nope", deps)).toEqual({
		refused: "no project nope",
	});
});
