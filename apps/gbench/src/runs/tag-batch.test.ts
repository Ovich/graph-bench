// A tag's labs sent side by side (the tag-unit spec): the room, each lab's turn, what a batch may spend. The API's count
// of requests is the judge.
import { afterEach, expect, test } from "bun:test";
import {
	answered,
	gate,
	labNames,
	type TagBench,
	tagBench,
} from "./tag-unit-bench";

const benches: TagBench[] = [];
const made = (options?: Parameters<typeof tagBench>[0]) => {
	const bench = tagBench(options);
	benches.push(bench);
	return bench;
};
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
const withLabs = async (bench: TagBench, names: string[], tag = "t") => {
	for (const name of names) await bench.lab(name, tag);
};
const until = async (holds: () => boolean, ms = 5_000) => {
	for (let waited = 0; !holds() && waited < ms; waited += 10)
		await Bun.sleep(10);
	expect(holds()).toBe(true);
};

test("a lab no longer free at its turn is not sent", async () => {
	const bench = made();
	await withLabs(bench, labNames(7));
	const hold = gate();
	bench.reply(async (lab) => {
		if (lab !== "c6x") await hold.opened;
		return answered();
	});
	// no experiment: each original has three free tries
	const batch = bench.resend({ tag: "t", n: "3" });
	await until(() => bench.total() === 6);
	expect((await bench.resend({ n: "2" }, ["c6x"])).exit).toBe(0);
	hold.open();
	const answer = await batch;
	expect(answer.exit).toBe(1);
	expect(bench.asked.get("c6x")).toBe(2);
});
