// What a tag's batch must never do: wedge its tag or the room, pay for what nobody agreed to, lose a failure, or have its
// labs purged under it. The API's count of requests is the judge.
import { afterEach, expect, test } from "bun:test";
import { chmodSync } from "node:fs";
import { join } from "node:path";
import { purgeVerb } from "../instance/purge-verb";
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
	expect((await purge({ all: true, ok: "delete it all" })).exit).toBe(0);
});
