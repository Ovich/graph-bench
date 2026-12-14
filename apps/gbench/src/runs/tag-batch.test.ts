// A tag's labs sent side by side (the tag-unit spec): the room, each lab's turn, what a batch may spend. The API's count
// of requests is the judge.
import { afterEach, expect, test } from "bun:test";
import {
	answered,
	gate,
	halfAnswered,
	labNames,
	refusal,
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

test("two batches together never have more than 18 sends in flight, and all are answered", async () => {
	const bench = made({ answerMs: 25 });
	await bench.experiment(50);
	await withLabs(bench, labNames(15), "t");
	await withLabs(bench, labNames(15, "d"), "u");
	const both = await Promise.all([
		bench.resend({ tag: "t", n: "3" }),
		bench.resend({ tag: "u", n: "3" }),
	]);
	expect(both.map((each) => each.exit)).toEqual([0, 0]);
	expect(bench.total()).toBe(90);
	expect(bench.mostOpen()).toBeLessThanOrEqual(18);
	expect(bench.mostOpen()).toBeGreaterThan(9);
});

test("a lab larger than the room goes alone and is not passed over; a single resend and an ask leave while it is full", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(6), "t");
	await bench.lab("big", "u");
	await bench.lab("alone", "v");
	await bench.resend({ n: "1" }, ["alone"]);
	const hold = gate();
	let openWithBig = 0;
	bench.reply(async (lab) => {
		if (lab === "alone") return answered();
		if (lab === "big") openWithBig = Math.max(openWithBig, 1);
		else await hold.opened;
		return answered();
	});
	const small = bench.resend({ tag: "t", n: "3" });
	await until(() => bench.total() === 7);
	const big = bench.resend({ tag: "u", n: "20" });
	const single = await bench.resend({ n: "1" }, ["alone"]);
	const ask = await bench.resend({ ask: "why?" }, ["v:alone/t:1"]);
	expect([single.exit, ask.exit]).toEqual([0, 0]);
	expect(bench.asked.get("big")).toBeUndefined();
	hold.open();
	expect((await small).exit).toBe(0);
	expect((await big).exit).toBe(0);
	expect(bench.asked.get("big")).toBe(20);
});

test("429s that come together halve the room once; it is whole again once nothing is in flight or waits", async () => {
	const bench = made({ answerMs: 40 });
	await bench.experiment(50);
	await withLabs(bench, labNames(12), "t");
	let refused = 0;
	let open = 0;
	let mostAfter = 0;
	bench.reply(async () => {
		// the first five sends are refused together
		if (refused < 5) {
			refused++;
			return refusal(429, 0.05);
		}
		open++;
		mostAfter = Math.max(mostAfter, open);
		await Bun.sleep(150);
		open--;
		return answered();
	});
	const slowed = await bench.resend({ tag: "t", n: "1" });
	expect(slowed.exit).toBe(0);
	expect(bench.total()).toBe(12 + 5);
	// 12 labs were out at once; what came later met a room of 9, never of 5 or less
	const twelve = labNames(18, "e");
	await withLabs(bench, twelve, "u");
	mostAfter = 0;
	await bench.resend({ tag: "u", n: "1" });
	expect(mostAfter).toBe(18);
});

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

test("the experiment ended midway: no other lab starts, exit 2", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(20));
	const hold = gate();
	bench.reply(async () => {
		await hold.opened;
		return answered();
	});
	const batch = bench.resend({ tag: "t", n: "3" });
	await until(() => bench.total() === 6);
	await bench.experimentVerb({ end: true });
	hold.open();
	const ended = await batch;
	expect(ended.exit).toBe(2);
	expect(ended.text).toContain("exp:1 ended");
	expect(bench.total()).toBe(18);
});

test("a plain resend of a tag whose batch runs is refused, with --missing as next", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(3));
	const hold = gate();
	bench.reply(async () => {
		await hold.opened;
		return answered();
	});
	const batch = bench.resend({ tag: "t", n: "3" });
	await until(() => bench.total() === 3);
	const second = await bench.resend({ tag: "t", n: "3" });
	expect(second.exit).toBe(2);
	expect(second.next[0]).toBe("gbench resend --tag t --n 3 --missing");
	hold.open();
	expect((await batch).exit).toBe(0);
	expect(bench.total()).toBe(9);
});

test("a batch never starts a lab past the budget, a single resend in flight counted", async () => {
	const bench = made();
	// a try's estimate: 100 tokens out, some in; its real cost here is far less
	await bench.experiment(0.0011);
	await withLabs(bench, labNames(6));
	await bench.lab("alone", "v");
	const hold = gate();
	bench.reply(async (lab) => {
		if (lab === "alone") await hold.opened;
		return answered();
	});
	const single = bench.resend({ n: "5" }, ["alone"]);
	await until(() => bench.asked.get("alone") === 1);
	const refused = await bench.resend({ tag: "t", n: "3" });
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("left of");
	expect(bench.total()).toBe(1);
	hold.open();
	await single;
	expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(0);
});

test("a try cut, dropped or half answered counts in spent at its estimate, marked; a 400 and a refused connection do not", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, ["half", "bad"]);
	bench.reply((lab) => (lab === "half" ? halfAnswered() : refusal(400)));
	await bench.resend({ tag: "t", n: "1" });
	const { tries, experiments } = bench.context.records;
	const spent = experiments.spendOf(1);
	expect(tries.ofVariant("half")[0]).toMatchObject({
		status: "failed",
		estimated: true,
	});
	expect(tries.ofVariant("half")[0]?.cost).toBeCloseTo(spent, 10);
	expect(spent).toBeGreaterThan(0);
	expect(tries.ofVariant("bad")[0]?.cost).toBeUndefined();
	expect((await bench.show("@exp")).text).toContain("by estimate (1 try)");
	// in flight: in no sum
	tries.add({
		variant: "half",
		round: 9,
		n: 9,
		kind: "try",
		status: "sending",
		cost: 1,
		estimated: true,
		experiment: 1,
	});
	expect(experiments.spendOf(1)).toBe(spent);
	expect(tries.ofVariant("half").at(-1)?.cost).toBeUndefined();
	tries.cutSending();
	expect(experiments.spendOf(1)).toBeCloseTo(spent + 1, 10);
});
