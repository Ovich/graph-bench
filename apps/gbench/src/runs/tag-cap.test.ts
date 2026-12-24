// A lab's sends under the project's spending cap (node-replay#D17): its original context's free samples go with no cap;
// under one every send, as a changed one always, needs a cap and room under it, and what it spent counts on the labs, never an experiment.
import { afterEach, expect, test } from "bun:test";
import { budgetVerb, spendingOf } from "../cost";
import { type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

const capped = (bench: TagBench, dollars: string) =>
	budgetVerb(bench.context as never, {
		verb: "budget",
		args: [dollars],
		flags: { ok: "a cap for the test" },
		folder: bench.context.folder as string,
	});

test("free samples go with no cap; under one every send does only where it leaves room; a counted send is refused with next until a cap leaves room; its spend is the labs'", async () => {
	const bench = tagBench();
	benches.push(bench);
	await bench.lab("c1x");
	expect((await bench.resend({ n: "3" }, ["c1x"])).exit).toBe(0);
	expect(bench.asked.get("c1x")).toBe(3);
	const none = await bench.resend({ n: "1" }, ["c1x"]);
	expect(none.exit).toBe(2);
	expect(none.text).toContain("no budget set: a changed send of v:c1x");
	expect(none.next).toEqual(["gbench budget <dollars> --ok '<their words>'"]);
	await capped(bench, "0");
	const zero = await bench.resend({ n: "1" }, ["c1x"]);
	expect(zero.exit).toBe(2);
	expect(zero.text).toContain("over the project's budget");
	expect(bench.asked.get("c1x")).toBe(3);
	await bench.lab("c2x");
	const held = await bench.resend({ n: "1" }, ["c2x"]);
	expect(held.exit).toBe(2);
	expect(held.text).toContain("over the project's budget: a send of v:c2x");
	const batch = await bench.resend({ tag: "t", n: "1" });
	expect(batch.exit).toBe(2);
	expect(batch.text).toContain(
		"over the project's budget: the sends of 2 labs (",
	);
	expect(bench.asked.get("c2x")).toBeUndefined();
	await capped(bench, "1");
	const asked = await bench.resend({ ask: "why?" }, ["v:c1x/t:1"]);
	expect(asked.exit).toBe(0);
	const before = spendingOf(bench.context.records as never)?.spent.labs;
	expect(before).toBeGreaterThan(0);
	await capped(bench, "0");
	const again = await bench.resend({ ask: "why?" }, ["v:c1x/t:1"]);
	expect(again.exit).toBe(2);
	expect(again.text).toContain(
		"over the project's budget: a question to v:c1x/t:1, priced at its max_tokens",
	);
	await capped(bench, "1");
	expect((await bench.resend({ n: "1" }, ["c1x"])).exit).toBe(0);
	expect(bench.asked.get("c1x")).toBe(5);
	const spending = spendingOf(bench.context.records as never);
	expect(spending?.spent.labs).toBeGreaterThan(0);
	expect(spending?.spent.experiments).toBe(0);
});
