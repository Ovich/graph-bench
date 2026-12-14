// What a tag's batch must never do: wedge its tag or the room, pay for what nobody agreed to, lose a failure, or have its
// labs purged under it. The API's count of requests is the judge.
import { afterEach, expect, test } from "bun:test";
import { chmodSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { purgeVerb } from "../instance/purge-verb";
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
/** Every answer waits until the test opens. */
const held = (bench: TagBench, isHeld = (_lab: string) => true) => {
	const hold = gate();
	bench.reply(async (lab) => {
		if (isHeld(lab)) await hold.opened;
		return answered();
	});
	return hold;
};
type Data = { spent: number; labs: { lab: string; why?: string }[] };
const whyOf = (answer: { data?: unknown }, lab: string) =>
	(answer.data as Data).labs.find((each) => each.lab === lab)?.why;

test("a lab whose folder cannot be read at its turn is that lab's row; the batch ends, and its tag and another's go on", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(8));
	await withLabs(bench, ["other"], "v");
	const hold = held(bench);
	const batch = bench.resend({ tag: "t", n: "3" });
	await until(() => bench.total() === 6);
	const folder = bench.context.records.labs.get("c7x")?.folder ?? "";
	writeFileSync(join(folder, ".lab", "index.json"), "{");
	hold.open();
	const sent = await batch;
	expect(sent.exit).toBe(1);
	expect(whyOf(sent, "c7x")).toContain("not sent: ");
	expect(bench.total()).toBe(21);
	const again = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(again.exit).toBe(1);
	expect(again.text).toContain("complete: 7 labs");
	expect(bench.total()).toBe(21);
	expect((await bench.resend({ tag: "v", n: "3" })).exit).toBe(0);
});

test.each([
	["its variant", "variants", "add"],
	["its first try", "tries", "add"],
	["its first answer", "tries", "update"],
] as const)(
	"records that refuse %s: that lab's row says it, nothing stays in flight, and it goes the next time",
	async (_what, table, write) => {
		const bench = made({ boundMs: 2_000 });
		await bench.experiment(50);
		await withLabs(bench, labNames(8));
		bench.reply((lab) => (lab === "c2x" ? refusal(400) : answered()));
		const writes = bench.context.records[table] as unknown as Record<
			string,
			(...args: unknown[]) => unknown
		>;
		const real = writes[write] as (...args: unknown[]) => unknown;
		writes[write] = (...args) => {
			const said = JSON.stringify(args[0]);
			if (said.includes('"c2x"')) throw new Error("disk full");
			return real(...args);
		};
		const sent = await bench.resend({ tag: "t", n: "3" });
		expect(sent.exit).toBe(1);
		expect(sent.text).toContain("disk full");
		expect(sent.text).toContain("complete: 7 labs");
		writes[write] = real;
		bench.reply(() => answered());
		await bench.resend({ tag: "t", n: "3", missing: true });
		const last = await bench.resend({ tag: "t", n: "3", missing: true });
		expect(last.exit).toBe(0);
		expect(bench.answeredOf("c2x")).toBe(3);
	},
);

test("an answer the records refuse for its size is failed, paid and counted; nothing stays sending", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(2));
	const { tries, experiments, labs } = bench.context.records;
	const real = tries.update;
	tries.update = (ref, change) => {
		if (change.response) throw new Error("disk full");
		real(ref, change);
	};
	const sent = await bench.resend({ tag: "t", n: "1" });
	expect(sent.exit).toBe(1);
	expect(sent.text).toContain("answered, not stored: disk full");
	const first = tries.ofVariant("c0x")[0];
	expect(first).toMatchObject({ status: "failed" });
	expect(first?.cost).toBeGreaterThan(0);
	expect(experiments.spendOf(1)).toBeCloseTo(2 * (first?.cost ?? 0), 10);
	expect(labs.get("c0x")?.spent).toBeCloseTo(first?.cost ?? 0, 10);
	expect((sent.data as Data).spent).toBeCloseTo(experiments.spendOf(1), 10);
});

test("an answer of which nothing can be recorded still counts against the budget", async () => {
	const bench = made();
	await withLabs(bench, ["lost", "next"]);
	const dry = await bench.resend({ tag: "t", n: "1", dry: true });
	const two = (dry.data as { estimate: { dollars: number } }).estimate.dollars;
	// less than one try's estimate: spent, it is over
	await bench.experiment(two * 0.45);
	const { tries } = bench.context.records;
	const real = tries.update;
	tries.update = () => {
		throw new Error("disk full");
	};
	// an answer that stops half-way: paid at its estimate
	bench.reply(() => halfAnswered());
	await bench.resend({ n: "1" }, ["lost"]).catch(() => {});
	tries.update = real;
	bench.reply(() => answered());
	expect((await bench.resend({ n: "1" }, ["next"])).exit).toBe(2);
	expect(bench.total()).toBe(1);
});

test("a lab whose index could not be written once goes the next time", async () => {
	const bench = made();
	await withLabs(bench, ["a"]);
	const folder = bench.context.records.labs.get("a")?.folder ?? "";
	const index = join(folder, ".lab", "index.json");
	chmodSync(index, 0o444);
	const sent = await bench.resend({ tag: "t", n: "3" });
	expect(whyOf(sent, "a")).toContain("not sent: ");
	expect(bench.total()).toBe(0);
	chmodSync(index, 0o644);
	expect((await bench.resend({ tag: "t", n: "3" })).exit).toBe(0);
	expect(bench.answeredOf("a")).toBe(3);
});

test("a new plain round, or a purge, leaves no failure of before to tell", async () => {
	const bench = made({ boundMs: 60 });
	await bench.experiment(50);
	/** The tag's lab fails in a batch whose answer came before its end, and a refused `--missing` heard it. */
	const failedUntold = async () => {
		await bench.lab("bad", "t");
		bench.reply(async (lab) => {
			await Bun.sleep(120);
			return lab === "bad" ? refusal(400) : answered();
		});
		expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(3);
		await Bun.sleep(300);
		bench.reply(() => answered());
	};
	await bench.lab("fine", "t");
	await failedUntold();
	const { experiments, labs } = bench.context.records;
	experiments.update(1, { paused: true });
	expect((await bench.resend({ tag: "t", n: "2", missing: true })).exit).toBe(
		7,
	);
	experiments.update(1, { paused: false });
	expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(0);
	const finished = await bench.resend({ tag: "t", n: "1", missing: true });
	expect(finished.exit).toBe(0);
	await failedUntold();
	const purged = await purgeVerb(bench.context as never, {
		verb: "purge",
		args: [],
		flags: { all: true },
		folder: "",
	});
	expect(purged.exit).toBe(0);
	expect(labs.list()).toEqual([]);
	await bench.lab("bad", "t");
	const after = await bench.resend({ tag: "t", n: "1", missing: true });
	expect(after.text).not.toContain("400");
	expect(after.exit).toBe(0);
});

test("a mandate not agreed: a lab whose free tries went meanwhile is not sent again, paid", async () => {
	const bench = made();
	await bench.experiment(50);
	bench.context.records.experiments.update(1, { state: "proposed" });
	await withLabs(bench, labNames(8));
	const hold = held(bench);
	const batch = bench.resend({ tag: "t", n: "3" });
	await until(() => bench.total() === 6);
	const single = bench.resend({ n: "3" }, ["c7x"]);
	await until(() => bench.total() === 7);
	hold.open();
	expect((await single).exit).toBe(0);
	const sent = await batch;
	expect(sent.exit).toBe(1);
	expect(whyOf(sent, "c7x")).toContain("no longer free");
	expect(bench.asked.get("c7x")).toBe(3);
	expect(bench.total()).toBe(24);
});

test("a batch begun with no experiment hears the pause of one opened later", async () => {
	const bench = made();
	await withLabs(bench, labNames(8));
	const hold = held(bench);
	const batch = bench.resend({ tag: "t", n: "3" });
	await until(() => bench.total() === 6);
	await bench.experiment(50);
	bench.context.records.experiments.update(1, { paused: true });
	hold.open();
	const sent = await batch;
	expect(sent.exit).toBe(7);
	expect(sent.text).toContain("2 labs not sent: paused by the person");
	expect(bench.total()).toBe(18);
});

test("a --missing that is refused keeps the batch's failures: the next one tells them and pays for none again", async () => {
	const bench = made({ boundMs: 60 });
	await bench.experiment(50);
	await withLabs(bench, [...labNames(3), "bad"]);
	bench.reply(async (lab) => {
		await Bun.sleep(120);
		return lab === "bad" ? refusal(400) : answered();
	});
	expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(3);
	await Bun.sleep(300);
	const { experiments } = bench.context.records;
	experiments.update(1, { paused: true });
	const refused = await bench.resend({ tag: "t", n: "2", missing: true });
	expect(refused.exit).toBe(7);
	experiments.update(1, { paused: false });
	bench.reply(() => answered());
	const told = await bench.resend({ tag: "t", n: "2", missing: true });
	expect(told.exit).toBe(1);
	expect(told.text).toContain("bad  v:bad");
	expect(bench.asked.get("bad")).toBe(1);
});

test("the budget is held by sends in flight: the refusal says to wait, not to end; an earlier experiment's on the question count", async () => {
	const bench = made();
	await withLabs(bench, ["out", "next"]);
	const dry = await bench.resend({ tag: "t", n: "1", dry: true });
	const two = (dry.data as { estimate: { dollars: number } }).estimate.dollars;
	// four tries by estimate; five are sent
	await bench.experiment(two * 2);
	const hold = held(bench);
	const out = bench.resend({ n: "5" }, ["out"]);
	await until(() => bench.total() === 1);
	const refused = await bench.resend({ n: "1" }, ["next"]);
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain("in flight");
	expect(refused.text).toContain("wait");
	expect(refused.next.join()).not.toContain("--end");
	bench.context.records.experiments.update(1, { state: "ended" });
	await bench.experiment(two * 2);
	expect((await bench.resend({ n: "1" }, ["next"])).exit).toBe(2);
	expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(2);
	expect(bench.total()).toBe(1);
	hold.open();
	await out;
	expect((await bench.resend({ n: "1" }, ["next"])).exit).toBe(0);
});

test("--missing says what the batch it waited for spent, whichever call started it", async () => {
	const bench = made({ boundMs: 60, answerMs: 120 });
	await bench.experiment(50);
	await withLabs(bench, labNames(3));
	expect((await bench.resend({ tag: "t", n: "1" })).exit).toBe(3);
	await Bun.sleep(300);
	const finished = await bench.resend({ tag: "t", n: "1", missing: true });
	expect(finished.exit).toBe(0);
	expect(bench.total()).toBe(3);
	const spent = bench.context.records.experiments.spendOf(1);
	expect(spent).toBeGreaterThan(0);
	expect((finished.data as Data).spent).toBeCloseTo(spent, 10);
	expect(finished.text).toContain("on this batch");
});

test("a try cut by a stop counts in its lab's spent, as in its experiment's", async () => {
	const bench = made({ boundMs: 60 });
	await bench.experiment(50);
	await withLabs(bench, ["a", "b"]);
	const hold = held(bench, (lab) => lab === "b");
	await bench.resend({ tag: "t", n: "1" });
	bench.restarted();
	const { labs, experiments } = bench.context.records;
	const spentOf = (lab: string) => labs.get(lab)?.spent ?? 0;
	expect(spentOf("b")).toBeGreaterThan(0);
	expect(spentOf("a") + spentOf("b")).toBeCloseTo(experiments.spendOf(1), 10);
	hold.open();
});

test("purge is refused while labs are sending or queued, with the batch's wait; after it, it goes", async () => {
	const bench = made();
	await withLabs(bench, labNames(8));
	await withLabs(bench, ["alone"], "v");
	const purge = (flags: Record<string, string | boolean>) =>
		purgeVerb(bench.context as never, {
			verb: "purge",
			args: [],
			flags,
			folder: "",
		});
	const hold = held(bench);
	const batch = bench.resend({ tag: "t", n: "3" });
	await until(() => bench.total() === 6);
	for (const flags of [{ all: true }, { "older-than": "1m" }, {}]) {
		const refused = await purge(flags as Record<string, string | boolean>);
		expect(refused.exit).toBe(2);
		expect(refused.text).toContain("being sent");
		expect(refused.next).toEqual(["gbench resend --tag t --n 3 --missing"]);
	}
	hold.open();
	expect((await batch).exit).toBe(0);
	const second = held(bench);
	const single = bench.resend({ n: "1" }, ["alone"]);
	await until(() => bench.asked.get("alone") === 1);
	const refused = await purge({ all: true });
	expect(refused.exit).toBe(2);
	expect(refused.next).toEqual(["gbench show v:alone"]);
	second.open();
	await single;
	expect(bench.context.records.labs.list().length).toBe(9);
	expect((await purge({ all: true })).exit).toBe(0);
});
