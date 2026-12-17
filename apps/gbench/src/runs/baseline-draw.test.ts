// The baseline is drawn under the experiment, on its own cases: answers a lab had before it are history, never the draw
// (exp:20's copy: `--missing` found them enough and sent nothing, and the self-check had no original to read).
import { afterEach, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

test("after the yes, the next line draws the experiment's own cases, and --missing counts only what was sent under it", async () => {
	const bench = tagBench();
	benches.push(bench);
	await bench.lab("a", "dev", "one");
	await bench.lab("b", "dev", "two");
	await bench.lab("h", "held", "three");
	// free answers from before the experiment: 3 a lab, as many as the draw asks
	await bench.resend({ tag: "dev", n: "3", missing: true });
	const before = bench.total();
	const started = await bench.experiment(5, "at-end", undefined, {
		cases: { of: "tag:dev", test: "tag:held" },
		self_check: undefined,
		rubric: {
			judged: [
				{ name: "clear", asks: "is it clear?" },
				{ name: "true", asks: "is it right?", guardrail: true },
			],
		},
	});
	expect(started.exit).toBe(EXIT.done);
	const shown = await bench.show("@exp");
	expect(shown.next).toContain("gbench resend --tag dev --n 3 --missing");
	// before the draw, the self-check says what draws it, never another tag
	const early = await bench.compare(["baseline", "baseline"]);
	expect(early.exit).toBe(EXIT.refused);
	expect(early.next).toEqual(["gbench resend --tag dev --n 3 --missing"]);
	const drawn = await bench.resend({ tag: "dev", n: "3", missing: true });
	expect(drawn.exit).toBe(EXIT.done);
	expect(bench.total() - before).toBe(6);
	const check = await bench.compare(["baseline", "baseline"]);
	expect(check.exit).toBe(EXIT.done);
});
