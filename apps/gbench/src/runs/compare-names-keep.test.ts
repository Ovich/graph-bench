// compare names a keep standing on either side, and the comparison it rests on; a comparison it draws is said to be the
// next step (criterion-verdicts T16, v2-F13).
import { afterEach, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { comparedBench, holds, judged, targetedAll } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

test("a keep on the person's word: compare says it and what it rests on, and that its draw is the next step", async () => {
	const all = await comparedBench(6);
	benches.push(all.bench);
	const { bench } = all;
	await all.send("shorter");
	await targetedAll(bench, ["v1"]);
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	const kept = await bench.decide(["v1", "keep", "reads better"], {
		agreed: "yes",
	});
	expect(kept.exit).toBe(EXIT.done);
	// the keep rests on compare:1: reading it again names it, and draws nothing
	const read = await bench.compare(["v1", "original"]);
	expect(read.text.split("\n")[0]).toMatch(
		/^v1 kept on the person's word, unconfirmed; it rests on compare:1$/,
	);
	expect(read.text).not.toContain("drawn: the next step");
	expect(bench.context.records.comparisons.of(1)).toHaveLength(1);
	// fresh samples asked: a new comparison, said to be the step that follows the keep
	await bench.resend({ tag: "t", version: "v1", n: "3" });
	await bench.resend({ tag: "t", version: "original", n: "3" });
	const fresh = await bench.compare(["v1", "original"], { fresh: true });
	expect(fresh.text).toMatch(
		/^v1 kept on the person's word, unconfirmed; it rests on compare:1\ncompare:2 drawn: the next step, v1 against original/,
	);
});
