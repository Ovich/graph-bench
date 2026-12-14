// `resend --tag <t> --version original|v12`: a version's requests drawn again in one batch, whatever the labs hold now.
import { afterEach, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { comparedBench } from "./compare-bench";
import type { TagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
/** Cases with an original and v1, an answer each; v1 is what the labs hold. */
async function made(count: number, budget?: number) {
	const all = await comparedBench(count, {
		n: "1",
		...(budget === undefined ? {} : { budget }),
	});
	benches.push(all.bench);
	await all.send("shorter", "1");
	const answersOf = (ending: string) =>
		all.cases.map(
			(name) =>
				all.bench.context.records.tries.answeredOf(`${name}${ending}`).count,
		);
	return { ...all, answersOf };
}

test("each lab's request of that version goes once, at the price said; what the labs hold now stays theirs", async () => {
	const { bench, answersOf } = await made(7);
	const total = bench.total();
	const dry = await bench.resend({
		tag: "t",
		version: "original",
		n: "3",
		dry: true,
	});
	expect(dry.text).toContain("would send 21 tries on 7 labs, under exp:1");
	expect(bench.total()).toBe(total);
	const sent = await bench.resend({ tag: "t", version: "original", n: "3" });
	expect(sent.exit).toBe(EXIT.done);
	expect(sent.text).toMatch(
		/tag t original: 7 labs, 3 tries each, under exp:1; about \$/,
	);
	expect(bench.total()).toBe(total + 21);
	expect([answersOf(""), answersOf("-2")]).toEqual([
		Array(7).fill(4),
		Array(7).fill(1),
	]);
	expect(sent.next).toEqual(["gbench show '@exp'"]);
	// the tag alone sends v1 as before
	await bench.resend({ tag: "t", n: "1" });
	expect(answersOf("-2")).toEqual(Array(7).fill(2));
});

test("a lab without that version is named and left out, and nothing of it is sent", async () => {
	const { bench, answersOf } = await made(4);
	await bench.lab("late", "t", "what is asked");
	const total = bench.total();
	const sent = await bench.resend({ tag: "t", version: "v1", n: "2" });
	expect(sent.exit).toBe(EXIT.done);
	expect(sent.text).toContain("left out, with no request of v1: late");
	expect(bench.total()).toBe(total + 8);
	expect(bench.asked.get("late")).toBeUndefined();
	expect(answersOf("-2")).toEqual(Array(4).fill(3));
});

test("sent twice at once, or finished by two agents: no case goes twice, and each wait line names the version", async () => {
	const { bench, answersOf } = await made(7);
	const flags = { tag: "t", version: "original", n: "3" };
	const [one, two] = await Promise.all([
		bench.resend(flags),
		bench.resend(flags),
	]);
	expect([one.exit, two.exit]).toEqual([EXIT.done, EXIT.refused]);
	expect(two.next).toEqual([
		"gbench resend --tag t --version original --n 3 --missing",
	]);
	expect(answersOf("")).toEqual(Array(7).fill(4));
	await Promise.all(
		[1, 2].map(() => bench.resend({ ...flags, n: "6", missing: true })),
	);
	expect(answersOf("")).toEqual(Array(7).fill(6));
	// named or not, what the labs hold is one batch
	const [plain, named] = await Promise.all([
		bench.resend({ tag: "t", n: "2" }),
		bench.resend({ tag: "t", version: "v1", n: "2" }),
	]);
	expect([plain.exit, named.exit]).toEqual([EXIT.done, EXIT.refused]);
	expect(answersOf("-2")).toEqual(Array(7).fill(3));
});

test("a version's batch beside the tag's own: the budget counts both, and each lab has what was asked", async () => {
	const { bench, answersOf } = await made(7);
	await Promise.all([
		bench.resend({ tag: "t", n: "2" }),
		bench.resend({ tag: "t", version: "original", n: "2" }),
	]);
	expect([answersOf(""), answersOf("-2")]).toEqual([
		Array(7).fill(3),
		Array(7).fill(3),
	]);
});

test("over the budget, no such version, no tag: refused with nothing sent", async () => {
	const dry = await (await made(4)).bench.resend({
		tag: "t",
		version: "original",
		n: "1",
		dry: true,
	});
	const round = (dry.data as { estimate: { dollars: number } }).estimate
		.dollars;
	const { bench } = await made(4, round * 4);
	const total = bench.total();
	const dear = await bench.resend({ tag: "t", version: "original", n: "20" });
	expect([dear.exit, dear.text]).toEqual([
		EXIT.refused,
		expect.stringContaining("would spend about"),
	]);
	// its next: is the same version, as many as the money pays for
	expect(dear.next[0]).toMatch(
		/^gbench resend --tag t --version original --n \d$/,
	);
	for (const [flags, why] of [
		[{ tag: "t", version: "v9" }, "v9 is no version"],
		[{ version: "v1" }, "--version sends a tag's labs"],
		[{ tag: "t", version: "v1", set: "a=1" }, "--tag resends each lab's"],
	] as const) {
		const refused = await bench.resend(flags);
		expect([refused.exit, refused.text]).toEqual([
			EXIT.refused,
			expect.stringContaining(why),
		]);
	}
	expect(bench.total()).toBe(total);
});
