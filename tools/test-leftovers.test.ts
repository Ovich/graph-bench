import { expect, test } from "bun:test";
import { leftoversIn } from "./test-leftovers.mjs";

const since = 10_000;
const run = 100;
const listing = [
	"1 0 0 shell",
	`${run} 1 ${since} node tools/test-leftovers.mjs bun test`,
	// the run's own child, then a detached one whose parent is gone
	`101 ${run} ${since + 5} bun C:\\wt\\sc-orch\\apps\\gbench\\src\\main.ts __serve`,
	`102 999 ${since + 9} node C:/wt/sc-orch/examples/anthropic-stub/anthropic-stub.mjs 47807`,
	// a sibling folder sharing the prefix, and another seat's process under a shell older than the run
	`103 ${run} ${since + 9} git worktree add C:/wt/sc-orch2`,
	`2 0 0 another shell`,
	`104 2 ${since + 9} bun C:/wt/sc-orch/apps/gbench/src/main.ts doctor`,
	// started before the run
	`105 1 ${since - 5000} node C:/wt/sc-orch/tools/e2e.mjs`,
].join("\n");

test("a leftover names the checkout as a whole path, started since the run, from the run or with its line lost", () => {
	expect(
		leftoversIn(listing, since, "C:\\wt\\sc-orch", run).map(({ pid }) => pid),
	).toEqual([101, 102]);
});
