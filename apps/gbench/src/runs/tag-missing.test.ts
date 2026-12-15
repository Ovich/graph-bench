// `resend --tag --missing` (the tag-unit spec): a batch started, waited for and finished by one line, no try paid twice,
// none lost, no loop. The API's count of requests is the judge.

import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { Cost } from "../cost";
import { labVerb } from "../lab";
import {
	answered,
	gate,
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
type Data = {
	complete: number;
	toGo: number;
	cut: number;
	spent: number;
	labs: { lab: string; why?: string }[];
	newestAnswerAt?: string;
};

test("a 429 without end stops the batch, exit 1, and no other lab starts", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(40), "t");
	bench.reply(() => refusal(429, 0.01));
	const stopped = await bench.resend({ tag: "t", n: "1", missing: true });
	expect(stopped.exit).toBe(1);
	expect(stopped.text).toContain("429");
	expect(bench.asked.size).toBeLessThanOrEqual(18 + 9);
	expect(bench.asked.size).toBeLessThan(40);
});

test("--missing starts a batch and finishes it; again, it sends nothing and says when the newest sample is from", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(10));
	const first = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(first.exit).toBe(0);
	expect(bench.total()).toBe(30);
	const again = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(again.exit).toBe(0);
	expect(bench.total()).toBe(30);
	expect(again.text).toMatch(
		/10 labs complete, nothing sent; newest sample \d\d:\d\d/,
	);
	expect(Date.parse((again.data as Data).newestAnswerAt ?? "")).toBeGreaterThan(
		Date.now() - 60_000,
	);
	// fewer asked than held: complete; more: the difference alone
	expect((await bench.resend({ tag: "t", n: "2", missing: true })).exit).toBe(
		0,
	);
	expect(bench.total()).toBe(30);
	expect((await bench.resend({ tag: "t", n: "4", missing: true })).exit).toBe(
		0,
	);
	expect(bench.total()).toBe(40);
});

test("past the bound it says what is to go, exit 3; run again it waits, and nothing is sent twice", async () => {
	const bench = made({ boundMs: 150, answerMs: 60 });
	await bench.experiment(50);
	await withLabs(bench, labNames(40));
	let answer = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(answer.exit).toBe(3);
	expect(answer.text).toMatch(/still sending: \d+ of 40 labs to go/);
	let calls = 1;
	while (answer.exit === 3 && calls++ < 60)
		answer = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(answer.exit).toBe(0);
	expect(bench.total()).toBe(120);
});

test("two agents finish the same tag together: each try is paid once", async () => {
	const bench = made({ answerMs: 20 });
	await bench.experiment(50);
	await withLabs(bench, labNames(12));
	const both = await Promise.all([
		bench.resend({ tag: "t", n: "3", missing: true }),
		bench.resend({ tag: "t", n: "3", missing: true }),
	]);
	expect(both.map((each) => each.exit)).toEqual([0, 0]);
	expect(bench.total()).toBe(36);
});

test("a single resend in flight counts with its tries not yet sent: they are waited for, never sent again", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, ["c0x", "c1x"]);
	const hold = gate();
	bench.reply(async (lab) => {
		if (lab === "c0x") await hold.opened;
		return answered();
	});
	const single = bench.resend({ n: "3" }, ["c0x"]);
	await until(() => bench.asked.get("c0x") === 1);
	const missing = bench.resend({ tag: "t", n: "3", missing: true });
	await until(() => bench.answeredOf("c1x") === 3);
	// try 1 has not begun to answer: tries 2 and 3 are on no record yet
	expect(bench.asked.get("c0x")).toBe(1);
	hold.open();
	await single;
	expect((await missing).exit).toBe(0);
	expect(bench.asked.get("c0x")).toBe(3);
	expect(bench.total()).toBe(6);
	expect(
		bench.context.records.tries.ofVariant("c0x").map((each) => each.n),
	).toEqual([1, 2, 3]);
});

test("a failed lab is reported by the call that waited for it, not sent again by it; the call after sends it", async () => {
	const bench = made({ boundMs: 120, answerMs: 50 });
	await bench.experiment(50);
	await withLabs(bench, labNames(20));
	let broken = true;
	let late = 50;
	bench.reply(async (lab) => {
		await Bun.sleep(late);
		return lab === "c0x" && broken ? refusal(400) : answered();
	});
	let answer = await bench.resend({ tag: "t", n: "3", missing: true });
	let calls = 1;
	while (answer.exit === 3 && calls++ < 60)
		answer = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(answer.exit).toBe(1);
	expect(answer.text).toContain("c0x");
	expect(answer.text).toContain("400 error_400");
	expect((answer.data as Data).labs.map((each) => each.lab)).toEqual(["c0x"]);
	// however many calls waited, the refused request went once
	expect(bench.asked.get("c0x")).toBe(1);
	expect(bench.total()).toBe(19 * 3 + 1);
	broken = false;
	// slower than the call's bound: it says so, exit 3, and the calls after send nothing twice
	late = 200;
	let again = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(again.exit).toBe(3);
	calls = 1;
	while (again.exit === 3 && calls++ < 60)
		again = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(again.exit).toBe(0);
	expect(bench.asked.get("c0x")).toBe(4);
	expect(bench.total()).toBe(20 * 3 + 1);
});

test("a refused key stops the batch, exit 1; with a good key the rest goes, each try once", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(30));
	let good = false;
	bench.reply(() => (good ? answered() : refusal(401)));
	const refused = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(refused.exit).toBe(1);
	expect(refused.text).toContain("401");
	const spoiled = bench.total();
	expect(spoiled).toBeLessThanOrEqual(6);
	good = true;
	// the first call may only report; the one after finishes
	let answer = await bench.resend({ tag: "t", n: "3", missing: true });
	if (answer.exit === 1)
		answer = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(answer.exit).toBe(0);
	expect(bench.total()).toBe(spoiled + 90);
});

test("after the bench stopped, what was cut is said and sent again, once; stopped twice, the same", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, ["c0x", "c1x"]);
	await bench.resend({ tag: "t", n: "1", missing: true });
	for (const round of [2, 3]) {
		const held = bench.answeredOf("c0x");
		for (const n of [held + 1, held + 2])
			bench.context.records.tries.add({
				variant: "c0x",
				round,
				n: n + round * 10,
				kind: "try",
				status: "sending",
				cost: 0.001,
				experiment: 1,
			});
		bench.restarted();
		const before = bench.total();
		const answer = await bench.resend({
			tag: "t",
			n: String(round + 1),
			missing: true,
		});
		expect(answer.exit).toBe(0);
		expect(answer.text).toContain(
			"2 samples were cut when the bench stopped: sent again",
		);
		expect((answer.data as Data).cut).toBe(2);
		expect(bench.total() - before).toBeLessThanOrEqual(4);
		const told = await bench.resend({
			tag: "t",
			n: String(round + 1),
			missing: true,
		});
		expect(told.text).not.toContain("cut");
		expect(told.exit).toBe(0);
	}
});

test("a lab that changed while the batch ran is not sent, and its base stays the new variant", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(8));
	const hold = gate();
	bench.reply(async () => {
		await hold.opened;
		return answered();
	});
	const batch = bench.resend({ tag: "t", n: "3" });
	await until(() => bench.total() === 6);
	await bench.lab("c7x", "t", "rebuilt");
	hold.open();
	const answer = await batch;
	expect(answer.exit).toBe(1);
	expect(answer.text).toContain("its variant changed");
	expect(bench.asked.get("c7x")).toBeUndefined();
	expect(
		(await bench.show("lab:c7x")).text +
			bench.context.records.variants
				.ofLab("c7x")
				.map((each) => each.name)
				.join(),
	).toContain("c7x-2");
	const after = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(after.exit).toBe(0);
	expect(bench.answeredOf("c7x-2")).toBe(3);
});

test("Pause stops a batch before its next lab: those in flight end, exit 7", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(20));
	const hold = gate();
	bench.reply(async () => {
		await hold.opened;
		return answered();
	});
	const batch = bench.resend({ tag: "t", n: "3", missing: true });
	await until(() => bench.total() === 6);
	const { Experiment } = await import("../experiment");
	expect(Experiment.pause(bench.context as never)).toBe(true);
	hold.open();
	const paused = await batch;
	expect(paused.exit).toBe(7);
	expect(paused.text).toContain("14 labs not sent: paused by the human");
	expect(bench.total()).toBe(18);
	// still paused: the next call meets the gate and sends nothing
	expect((await bench.resend({ tag: "t", n: "3", missing: true })).exit).toBe(
		7,
	);
	expect(bench.total()).toBe(18);
	await bench.experimentVerb({ continue: true });
	expect((await bench.resend({ tag: "t", n: "3", missing: true })).exit).toBe(
		0,
	);
	expect(bench.total()).toBe(60);
});

test("next: during a plain round whose total would pass 20 waits for it, and only then says it cannot be finished so", async () => {
	const bench = made({ boundMs: 100 });
	await bench.experiment(50);
	await withLabs(bench, labNames(2));
	for (const n of ["20"]) await bench.resend({ tag: "t", n, missing: true });
	await until(() => bench.answeredOf("c1x") === 20);
	const hold = gate();
	let spoiled = 0;
	bench.reply(async (lab) => {
		await hold.opened;
		if (lab === "c1x" && spoiled++ === 0) return refusal(400);
		return answered();
	});
	const round = await bench.resend({ tag: "t", n: "3" });
	expect(round.exit).toBe(3);
	expect(round.next[0]).toBe("gbench resend --tag t --n 20 --missing");
	const before = bench.total();
	const waiting = await bench.resend({ tag: "t", n: "20", missing: true });
	expect(waiting.exit).toBe(3);
	hold.open();
	let after = await bench.resend({ tag: "t", n: "20", missing: true });
	for (let calls = 0; after.exit === 3 && calls < 30; calls++)
		after = await bench.resend({ tag: "t", n: "20", missing: true });
	expect(after.exit).toBe(1);
	expect(after.text).toContain("c1x");
	expect(after.text).toContain("cannot be finished with --missing");
	// nothing but the round itself was sent
	expect(bench.total() - before).toBeLessThanOrEqual(6);
});

test("labs held 6 and 3, the round stopped between two calls: the labs not sent are named, with the batch's exit, though nothing lacks", async () => {
	const bench = made({ boundMs: 100 });
	await bench.experiment(50);
	const names = labNames(8);
	await withLabs(bench, names);
	await bench.resend({ tag: "t", n: "3", missing: true });
	await until(() => names.every((name) => bench.answeredOf(name) === 3));
	// the last one holds six
	await bench.resend({ n: "3" }, ["c7x"]);
	const hold = gate();
	bench.reply(async () => {
		await hold.opened;
		return answered();
	});
	const before = bench.total();
	const round = await bench.resend({ tag: "t", n: "3" });
	expect(round.exit).toBe(3);
	expect(round.next[0]).toBe("gbench resend --tag t --n 6 --missing");
	const { Experiment } = await import("../experiment");
	Experiment.pause(bench.context as never);
	hold.open();
	await until(() => bench.total() - before === 18);
	await Bun.sleep(50);
	await bench.experimentVerb({ continue: true });
	let after = await bench.resend({ tag: "t", n: "6", missing: true });
	for (let calls = 0; after.exit === 3 && calls < 30; calls++)
		after = await bench.resend({ tag: "t", n: "6", missing: true });
	// c6x lacked three and was sent; c7x held six already: its round never went, and that is said
	expect(after.exit).toBe(7);
	expect((after.data as Data).labs).toMatchObject([
		{ lab: "c7x", why: "not sent: paused by the human" },
	]);
	expect(after.text).toContain("1 lab not sent: paused by the human");
	expect(bench.total() - before).toBe(21);
});

test("an early lab that cost more than its estimate stops the batch at the budget, exit 2", async () => {
	const bench = made();
	await bench.experiment(0.02);
	await withLabs(bench, labNames(20));
	const costly = new Response(
		[
			{ type: "message_start", message: { usage: { input_tokens: 10 } } },
			{
				type: "content_block_start",
				index: 0,
				content_block: { type: "text", text: "" },
			},
			{
				type: "content_block_delta",
				index: 0,
				delta: { type: "text_delta", text: "long" },
			},
			{ type: "message_delta", delta: {}, usage: { output_tokens: 1_000_000 } },
			{ type: "message_stop" },
		]
			.map((event) => `data: ${JSON.stringify(event)}\n\n`)
			.join(""),
	);
	const text = await costly.text();
	bench.reply(() => new Response(text));
	const stopped = await bench.resend({ tag: "t", n: "3", missing: true });
	expect(stopped.exit).toBe(2);
	expect(stopped.text).toContain("budget");
	// six labs at most were out when the first cost came in
	expect(bench.asked.size).toBeLessThanOrEqual(6);
	expect(bench.total()).toBe(bench.asked.size * 3);
});

test("a model with no price: nothing goes under a budget until one is given, by whichever line; then it is counted", async () => {
	const bench = made({ model: "claude-nobody-knows" });
	await withLabs(bench, labNames(3));
	// before any experiment the free tries go, and their cost is not called nothing
	const free = await bench.resend({ tag: "t", n: "1" });
	expect(free.text).toContain(
		"outside any experiment and its budget; no price is known for claude-nobody-knows: gbench experiment --price",
	);
	expect(free.text).toContain(
		"spent an unknown sum (3 samples of a model without a price) on this batch",
	);
	expect(free.data).toMatchObject({ spent: null });
	await bench.experiment(2);
	const sent = bench.total();
	for (const [flags, args] of [
		[{ tag: "t", n: "1" }, []],
		[{ tag: "t", n: "2", missing: true }, []],
		[{ n: "1" }, ["c0x"]],
		[{ ask: "why?" }, ["v:c0x/t:1"]],
	] as [Record<string, string | boolean>, string[]][]) {
		const refused = await bench.resend(flags, args);
		expect(refused.exit).toBe(2);
		expect(refused.text).toContain(
			"no price for claude-nobody-knows: the budget of $2.00 would stop nothing",
		);
		expect(refused.next).toEqual([
			"gbench experiment --price 'claude-nobody-knows=<input>/<output>'",
		]);
	}
	expect((await bench.resend({ tag: "t", n: "1", dry: true })).text).toContain(
		"would be refused: no price for claude-nobody-knows",
	);
	expect(bench.total()).toBe(sent);
	expect(
		(await bench.experimentVerb({ price: "claude-nobody-knows" })).exit,
	).toBe(2);
	await bench.experimentVerb({ price: "claude-nobody-knows=3/15" });
	const priced = await bench.resend({ tag: "t", n: "1" });
	expect(priced.exit).toBe(0);
	// 10 in at $3 and 5 out at $15 a million, three times
	expect((priced.data as Data).spent).toBeCloseTo(3 * 0.000105, 10);
	expect(bench.context.records.experiments.spendOf(1)).toBeCloseTo(
		3 * 0.000105,
		10,
	);
});

test("--missing needs a tag, and 1 to 20", async () => {
	const bench = made();
	await bench.lab("a");
	expect((await bench.resend({ missing: true }, ["a"])).exit).toBe(2);
	for (const n of ["0", "21"])
		expect((await bench.resend({ tag: "t", n, missing: true })).exit).toBe(2);
	expect(bench.total()).toBe(0);
});

test("over the budget: the refusal's next: is the total the money left pays for, and it goes; none when not even one try fits", async () => {
	const bench = made();
	await bench.experiment(50);
	await withLabs(bench, labNames(4));
	const dry = await bench.resend({ tag: "t", n: "1", dry: true });
	const each = (dry.data as { estimate: { dollars: number } }).estimate.dollars;
	for (const [flags, tail] of [
		[{}, ""],
		[{ missing: true }, " --missing"],
	] as const) {
		const tight = made();
		await tight.experiment(each * 3.5);
		await withLabs(tight, labNames(4));
		const refused = await tight.resend({ tag: "t", n: "9", ...flags });
		expect(refused.exit).toBe(2);
		expect(tight.total()).toBe(0);
		expect(refused.next).toEqual([`gbench resend --tag t --n 3${tail}`]);
		expect(refused.text).toContain("lower --n");
		const sent = await tight.resend({ tag: "t", n: "3", ...flags });
		expect(sent.exit).toBe(0);
		expect(tight.total()).toBe(12);
	}
	const none = made();
	await none.experiment(each / 2);
	await withLabs(none, labNames(4));
	const refused = await none.resend({ tag: "t", n: "9" });
	expect(refused.next).toEqual(["gbench show '@exp'"]);
});

// ── the money review of the price ────────────────────────────────────────

const priced = (bench: TagBench, price: string) =>
	bench.experimentVerb({ price });

test("a request is priced by its own model, spaced or not, never by one named in a tool; fast mode by its own figure", async () => {
	const bench = made();
	const bodyOf = (more: object, indent?: number) =>
		JSON.stringify(
			{
				max_tokens: 1_000_000,
				tools: [{ name: "ask", input_schema: { model: "claude-haiku-5-5" } }],
				messages: [{ role: "user", content: "x" }],
				...more,
			},
			null,
			indent,
		);
	const costOf = async (name: string, body: string) => {
		await labVerb(bench.context as never, {
			verb: "lab",
			args: [],
			flags: { "from-request": `${name}.json`, as: name, tag: name },
			folder: ".",
			inputText: body,
		});
		const dry = await bench.resend({ tag: name, n: "1", dry: true });
		return (dry.data as { estimate: { dollars: number; unpriced: number } })
			.estimate;
	};
	const opus = { model: "claude-opus-5-5" };
	// a million tokens out at $20
	expect((await costOf("first", bodyOf(opus))).dollars).toBeCloseTo(20, 2);
	expect((await costOf("spaced", bodyOf(opus, 2))).dollars).toBeCloseTo(20, 2);
	expect(
		(await costOf("fast", bodyOf({ ...opus, speed: "fast" }))).dollars,
	).toBeCloseTo(40, 2);
	expect(
		(await costOf("slow", bodyOf({ model: "claude-opus-4-8", speed: "fast" })))
			.unpriced,
	).toBe(1);
});

test("a price given later counts what was answered before it; until then every spend says what is unknown", async () => {
	const bench = made({ model: "claude-nobody-knows" });
	await withLabs(bench, labNames(3));
	await bench.resend({ tag: "t", n: "1" });
	expect((await bench.show("lab:c0x")).text).toContain(
		"spent an unknown sum (1 sample of a model without a price) on the lab",
	);
	await bench.experiment(2);
	const given = await priced(bench, "claude-nobody-knows=3/15");
	expect(given.text).toContain(
		"3 samples from before it are counted now: $0.00",
	);
	expect(bench.context.records.labs.get("c0x")?.spent).toBeCloseTo(
		0.000105,
		10,
	);
	expect((await bench.show("lab:c0x")).text).toContain(
		"spent $0.00010 on the lab",
	);
	const path = join(
		bench.context.records.project.folder,
		".graph-bench",
		"prices.json",
	);
	const hold = gate();
	bench.reply(async () => {
		await hold.opened;
		return answered();
	});
	const sending = bench.resend({ tag: "t", n: "1" });
	await until(() => bench.total() === 6);
	// the file breaks while they are out: they keep the price they left with
	writeFileSync(path, "{");
	hold.open();
	await sending;
	const { records } = bench.context;
	expect(records.experiments.spendOf(1)).toBeCloseTo(3 * 0.000105, 10);
	const refused = await bench.resend({ tag: "t", n: "1" });
	expect(refused.text).toContain(
		"no price for claude-nobody-knows (.graph-bench/prices.json cannot be read:",
	);
});

test("--price: not over a shipped one, not turned round unsaid; a row by hand needs numbers above 0", async () => {
	const bench = made();
	await bench.experiment(2);
	expect((await priced(bench, "claude-opus-5-5=1/2")).text).toContain(
		"claude-opus-5-5 has its price: $4 in and $20 out",
	);
	const turned = await priced(bench, "claude-x=15/3");
	expect([turned.exit, turned.next]).toEqual([
		2,
		[
			"gbench experiment --price claude-x=3/15",
			"gbench experiment --price claude-x=15in/3out",
		],
	]);
	expect((await priced(bench, "claude-x=15in/3out")).exit).toBe(0);
	// given once, it can be given again
	expect((await priced(bench, "claude-x=3/15")).exit).toBe(0);
	writeFileSync(
		join(bench.context.records.project.folder, ".graph-bench", "prices.json"),
		JSON.stringify({ models: { "claude-x": { input: 0, output: 0 } } }),
	);
	expect((await priced(bench, "claude-y=3/15")).text).toContain(
		"claude-x needs input, output, cache_read, write_5m, write_1h, each a number above 0",
	);
});

test("answers that an older bench could not price are counted when the bench opens them, once", async () => {
	const bench = made({ model: "claude-opus-4-8" });
	await withLabs(bench, labNames(3));
	await bench.experiment(2);
	await bench.resend({ tag: "t", n: "1" });
	const { records } = bench.context;
	const spent = records.experiments.spendOf(1);
	expect(spent).toBeGreaterThan(0);
	// as 0.1.12 left them, its table without the model
	unpricedAll(bench);
	expect(records.experiments.spendOf(1)).toBe(0);
	expect(Cost.countOlder(bench.context as never)).toHaveLength(3);
	expect(records.experiments.spendOf(1)).toBeCloseTo(spent, 10);
	expect(Cost.countOlder(bench.context as never)).toEqual([]);
});

test("a price that comes while its tries are out counts them as they land; a price changed is shown beside the spend", async () => {
	const bench = made({ model: "claude-nobody-knows" });
	await withLabs(bench, labNames(2));
	const hold = gate();
	bench.reply(async () => {
		await hold.opened;
		return answered();
	});
	const sending = bench.resend({ tag: "t", n: "1" });
	await until(() => bench.total() === 2);
	await bench.experiment(2);
	await priced(bench, "claude-nobody-knows=3/15");
	hold.open();
	await sending;
	expect(bench.context.records.labs.get("c0x")?.spent).toBeCloseTo(
		0.000105,
		10,
	);
	await priced(bench, "claude-nobody-knows=4/20");
	expect((await bench.show("exp:1")).text).toContain(
		"claude-nobody-knows at 4/20 as given",
	);
});

/** Every answer's cost taken away, as a bench without the model's price wrote it. */
function unpricedAll(bench: TagBench): void {
	const path = join(bench.context.records.project.folder, "..");
	for (const file of new Bun.Glob("**/*.sqlite").scanSync({
		cwd: path,
		dot: true,
		absolute: true,
	})) {
		const database = new Database(file);
		database.run("UPDATE tries SET cost = NULL WHERE status = 'answered'");
		database.close();
	}
}
