// `resend --tag <t> --version original|v12`: a version's requests drawn again in one batch, whatever the labs hold now.
import { afterEach, expect, test } from "bun:test";
import { EXIT } from "@graph-bench/contracts";
import { Experiment, type HeldVersion } from "../experiment";
import type { ExperimentRecord } from "../records";
import { comparedBench } from "./compare-bench";
import { answered, gate, type TagBench, tagBench } from "./tag-unit-bench";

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
	expect(dry.text).toContain("would send 21 samples on 7 labs, under exp:1");
	expect(bench.total()).toBe(total);
	const sent = await bench.resend({ tag: "t", version: "original", n: "3" });
	expect(sent.exit).toBe(EXIT.done);
	expect(sent.text).toMatch(
		/tag t original: 7 labs, 3 samples each, under exp:1; about \$/,
	);
	expect(bench.total()).toBe(total + 21);
	expect([answersOf(""), answersOf("-2")]).toEqual([
		Array(7).fill(4),
		Array(7).fill(1),
	]);
	expect(sent.next).toEqual(["gbench show tag:t --version original"]);
	expect((await bench.show("tag:t", { version: "original" })).text).toContain(
		"tag t, the original: 7 labs, 28 samples answered",
	);
	expect((await bench.show("tag:t", { version: "v1" })).text).toContain(
		'tag t, v1 "shorter": 7 labs, 7 samples answered',
	);
	// the tag alone sends v1 as before
	await bench.resend({ tag: "t", n: "1" });
	expect(answersOf("-2")).toEqual(Array(7).fill(2));
});

// a lab without the version has it carried from its edit when the edited text is the same (confirm-next-lines.test.ts);
// here its system differs, so it is left out, the reason said
test("a lab without that version, its edit not carried there, is named and left out, and nothing of it is sent", async () => {
	const { bench, answersOf } = await made(4);
	await bench.lab("late", "t", "what is asked", "another system");
	const total = bench.total();
	const sent = await bench.resend({ tag: "t", version: "v1", n: "2" });
	expect(sent.exit).toBe(EXIT.done);
	expect(sent.text).toContain("left out, with no request of v1: late");
	expect(sent.text).toContain(
		"v1's edit of system[0].system.md was made on other text than late's",
	);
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
	// what the running batch brings each lab to: 1 held and 3 more
	expect(two.next).toEqual([
		"gbench resend --tag t --version original --n 4 --missing",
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
		expect.stringContaining("may spend $"),
	]);
	// its next: is the same version, as many as the money pays for
	expect(dear.next[0]).toMatch(
		/^gbench resend --tag t --version original --n \d$/,
	);
	for (const [flags, why] of [
		[{ tag: "t", version: "v9" }, "no v9 in exp:1 (v1)"],
		[{ version: "v9" }, "no v9 in exp:1 (v1)"],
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

// ── the money review of 2026-12-14: one request is one thing, whatever line names it ──

const missingOf = (bench: TagBench, version: string, n: string) =>
	bench.resend({ tag: "t", version, n, missing: true });

test("--missing for a version waits for the tag's own batch where they share a variant: nothing is paid twice", async () => {
	const { bench, cases } = await comparedBench(14, { n: "1" });
	benches.push(bench);
	// the six that hold v1 come last: still queued when the other line asks for them
	const last = cases.slice(8);
	for (const name of last) {
		await bench.lab(name, "t", "what is asked", "shorter");
		await bench.resend({ n: "1", why: "shorter" }, [name]);
	}
	bench.reply(async () => {
		await Bun.sleep(20);
		return answered();
	});
	await Promise.all([
		bench.resend({ tag: "t", n: "3" }),
		missingOf(bench, "v1", "4"),
	]);
	expect(last.map((name) => bench.answeredOf(`${name}-2`))).toEqual(
		Array(6).fill(4),
	);
});

test("what a version's send says next names the version, though the labs hold it now", async () => {
	const { bench } = await comparedBench(3, { n: "1" });
	benches.push(bench);
	bench.reply((lab) =>
		lab === "c1x" ? new Response("{}", { status: 400 }) : answered(),
	);
	const cut = await bench.resend({ tag: "t", version: "original", n: "3" });
	expect(cut.next).toEqual([
		"gbench resend --tag t --version original --n 4 --missing",
	]);
});

test("one new lab under the tag does not let the same line go twice", async () => {
	const { bench, cases } = await comparedBench(7, { n: "1" });
	benches.push(bench);
	const hold = gate();
	bench.reply(async () => {
		await hold.opened;
		return answered();
	});
	const flags = { tag: "t", version: "original", n: "3" };
	const first = bench.resend(flags);
	await bench.lab("late", "t", "what is asked");
	const second = await bench.resend(flags);
	hold.open();
	await first;
	expect(second.exit).toBe(EXIT.refused);
	expect(cases.map((name) => bench.answeredOf(name))).toEqual(Array(7).fill(4));
});

test("a failure is told once whichever line asks, never paid again untold, and holds back no other version", async () => {
	const { bench } = await made(3);
	const fails = (one: string) =>
		bench.reply((lab, _nth, system) =>
			lab === "c1x" && system === one
				? new Response("{}", { status: 500 })
				: answered(),
		);
	fails("shorter");
	// one lab has no v1: the two lines are for other labs, and share this failure
	await bench.lab("late", "t", "what is asked");
	const bounded = Object.assign(bench.context, { boundMs: 1 });
	await bench.resend({ tag: "t", n: "2" });
	bounded.boundMs = 90_000;
	await Bun.sleep(300);
	const asked = bench.asked.get("c1x") ?? 0;
	const told = await missingOf(bench, "v1", "3");
	expect([told.exit, told.text]).toEqual([
		EXIT.failed,
		expect.stringContaining("c1x"),
	]);
	expect(bench.asked.get("c1x")).toBe(asked);
	// told now: the next call sends it again
	await missingOf(bench, "v1", "3");
	expect(bench.asked.get("c1x")).toBeGreaterThan(asked);
	// c1x's v1 failed: its original is another request
	expect((await missingOf(bench, "original", "3")).exit).toBe(EXIT.done);
});

test("the price said for a draw is of every lab it sends; --json names those left out", async () => {
	const { bench } = await made(3);
	// its system apart: v1's edit is not carried to it
	await bench.lab("twin", "t", "what is asked", "another system");
	bench.context.records.labs.setCase("twin", "c0x");
	await bench.resend({ n: "1" }, ["twin"]);
	const { records } = bench.context;
	const original = Experiment.versions(
		bench.context as never,
		records.experiments.get(1) as ExperimentRecord,
	).get("original");
	const { line, dollars } = Experiment.draw(
		bench.context as never,
		original as HeldVersion,
	);
	expect(line).toBe("gbench resend --tag t --version original --n 3");
	const each = records.tries.ofVariant("twin")[0]?.cost ?? 0;
	expect(dollars).toBeCloseTo(each * 3 * 4, 10);
	const sent = await bench.resend({ tag: "t", version: "v1", n: "1" });
	expect(sent.data).toMatchObject({ version: "v1", leftOut: ["twin"] });
});

test("an original answered only before the experiment is the original all the same: --version original sends it under it", async () => {
	const bench = tagBench();
	benches.push(bench);
	await bench.lab("c0x", "t", "what is asked", undefined, false);
	await bench.resend({ n: "1" }, ["c0x"]);
	await bench.experiment(50);
	const sent = await bench.resend({ tag: "t", version: "original" });
	expect(sent.exit).toBe(EXIT.done);
	expect(sent.text).toContain("sent: the original");
	expect(bench.total()).toBe(4);
});

test("a new lab without the version is in no price and not sent: the advised line keeps naming it", async () => {
	const { bench } = await made(3);
	await bench.lab("late", "t", "what is asked");
	const { records } = bench.context;
	const v1 = Experiment.versions(
		bench.context as never,
		records.experiments.get(1) as ExperimentRecord,
	).get("why:shorter");
	expect(Experiment.draw(bench.context as never, v1 as HeldVersion).line).toBe(
		"gbench resend --tag t --version v1 --n 3",
	);
});

test("two tags that share a lab: the refusal gives the line that waits, and each answer says its own labs' money", async () => {
	const bench = tagBench();
	benches.push(bench);
	await bench.experiment(50);
	for (const [name, tag] of [
		["c0x", "t"],
		["c1x", "t,u"],
		["c2x", "u"],
	] as const)
		await bench.lab(name, tag);
	const hold = gate();
	bench.reply(async () => {
		await hold.opened;
		return answered();
	});
	const first = bench.resend({ tag: "t", n: "2" });
	const refused = await bench.resend({ tag: "u", n: "2" });
	expect([refused.exit, refused.next]).toEqual([
		EXIT.refused,
		["gbench resend --tag t --n 2 --missing"],
	]);
	const other = bench.resend({ tag: "u", n: "2", missing: true });
	hold.open();
	await first;
	const { data } = await other;
	const spentOn = (...names: string[]) =>
		names
			.flatMap((name) => bench.context.records.tries.ofVariant(name))
			.reduce((sum, each) => sum + (each.cost ?? 0), 0);
	expect((data as { spent: number }).spent).toBeCloseTo(
		spentOn("c1x", "c2x"),
		10,
	);
});

test("1000 labs a stop left out: --missing says them without reading every folder again for each", async () => {
	const bench = tagBench();
	benches.push(bench);
	await bench.experiment(50);
	const names = Array.from({ length: 1000 }, (_, at) => `s${at}x`);
	for (const name of names) await bench.lab(name, "t");
	bench.reply(() => new Response("{}", { status: 401 }));
	const bounded = Object.assign(bench.context, { boundMs: 1 });
	await bench.resend({ tag: "t", n: "1" });
	bounded.boundMs = 90_000;
	await Bun.sleep(500);
	// a key refused again: it sends nothing, and reads what was left out
	const at = performance.now();
	await bench.resend({ tag: "t", n: "1", missing: true });
	expect(performance.now() - at).toBeLessThan(4_000);
}, 60_000);
