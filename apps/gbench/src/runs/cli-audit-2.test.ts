// The auditor's second walk: what was left of the first, and what it met anew.

import { Database } from "bun:sqlite";
import { afterEach, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { EXIT, type VerbRequest } from "@graph-bench/contracts";
import { Experiment, humanVerb } from "../experiment";
import { waitedOnHuman } from "../experiment/experiment-wait";
import { labVerb } from "../lab";
import { usageText } from "../lib/verb-table";
import { comparedBench, holds, judged, RUBRIC } from "./compare-bench";
import { answered, type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});

const fileOf = (name: string, system?: string) => ({
	path: `requests/${name}.json`,
	text: JSON.stringify({
		model: "claude-haiku-5-5",
		max_tokens: 100,
		...(system ? { system } : {}),
		messages: [{ role: "user", content: `${name} what is asked` }],
	}),
});
const imported = (
	bench: TagBench,
	files: ReturnType<typeof fileOf>[],
	flags: Record<string, string> = {},
) =>
	labVerb(
		bench.context as never,
		{
			verb: "lab",
			args: [],
			flags: { "from-request": "requests", ...flags },
			folder: ".",
			files,
		} as VerbRequest,
	);

test("an original imported and never sent is the original: --from original writes from it, --version original sends it", async () => {
	const bench = tagBench();
	benches.push(bench);
	bench.reply((_lab, nth, system = "original") =>
		answered(`${system} answer ${nth}`),
	);
	await bench.experiment(50, "at-end", RUBRIC);
	const cases = ["rome", "oslo"];
	await imported(
		bench,
		cases.map((name) => fileOf(name)),
		{ tag: "t" },
	);
	const from = await imported(
		bench,
		cases.map((name) => fileOf(name, "shorter")),
		{ tag: "t", why: "shorter", from: "original" },
	);
	expect(from.exit).toBe(EXIT.done);
	expect(bench.context.records.variants.get("rome-2")?.parent).toBe("rome");
	const sent = await bench.resend({ tag: "t", version: "original", n: "1" });
	expect(sent.exit).toBe(EXIT.done);
	expect(bench.answeredOf("rome")).toBe(1);
	expect(bench.answeredOf("rome-2")).toBe(0);
});

test("--again alone: the last whole comparison under an older rubric of a version undecided under the rubric in force; else the list", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	await bench.decide(["v1", "keep", "clear +2"], { agreed: "yes" });
	await send("kinder");
	judged(await bench.compare(["v2"], { pairs: "1" }), holds("kinder"));
	await bench.compare(["v2"], { pairs: "1" });
	await bench.decide(["v2", "drop", "kinder -1"]);
	await bench.experimentVerb(
		{ rubric: "r.json", agreed: "dates too" },
		JSON.stringify({
			good: [RUBRIC[0], { name: "dates", asks: "Is every date right?" }],
		}),
	);
	// v1's keep was before the rubric in force: its whole comparison is judged again; v2's pilot is never taken
	const again = await bench.compare([], { again: true });
	// v2-F13: the keep it measures said first, the draw said to be the next step
	expect(again.text).toMatch(
		/^v1 kept on the person's word, unconfirmed; it rests on compare:1\ncompare:3 drawn: the next step, v1 against original under rubric 2\ncompare:3 {2}to judge$/m,
	);
	expect(again.next[0]).toBe("gbench compare v1 original");
	judged(again, holds("shorter"));
	await bench.compare(["v1", "original"], { again: true });
	await bench.decide(["v1", "keep", "clear +2 under rubric 2"], {
		agreed: "yes",
	});
	const none = await bench.compare([], { again: true });
	expect([none.exit, none.text.split("\n")[0]]).toEqual([
		EXIT.refused,
		"--again alone takes the last whole comparison judged under an older rubric whose version has no decision under rubric 2: none; name the two",
	]);
	expect(none.text).toContain("v2 vs v1  pilot  rubric 1  v2 dropped");
});

test("one layout: compare's finished answer is show compare:N, the block for the human after it; checks are rows, CIs said", async () => {
	const { bench, send } = await comparedBench(6, {
		good: [
			...RUBRIC,
			{ name: "short", passes_when: "under 9 words", grader: "script" },
		],
	});
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	const verb = await bench.compare(["v1"]);
	const shown = await bench.show("compare:1");
	const [pane, block] = verb.text.split("\nfor the human, as it stands:");
	expect(pane).toBe(shown.text);
	expect(block).toContain("v1 vs original (baseline)");
	// each criterion its evidence, a row: win rate on cases and its CI (criterion-verdicts#D3)
	expect(shown.text).toMatch(
		/\n {2}clear +100 % \(95 % CI \d+–100\) {2}6 W · 0 T · 0 L on 6 cases · pairwise\n/,
	);
	expect(shown.text).toContain(
		"how sure: per criterion, win rate on cases with its 95 % CI",
	);
	expect(shown.text).not.toContain("position bias 50 %");
	expect(shown.text).toMatch(
		/\n {2}short \(check\) +not graded +not graded +under 9 words/,
	);
	expect((await bench.show("@exp", { rubrics: true })).text).toContain(
		"  short: under 9 words (a check)",
	);
	// a keep that waits: what comes next is the human's word
	await bench.decide(["v1", "keep", "clear +2"]);
	expect((await bench.show("compare:1")).next).toEqual([
		"gbench decide v1 keep '<reason>' --agreed '<their words>'",
	]);
});

test("show '@exp' says what waits on a line and exits 0; only wait exits 7; a question is the experiment's, or a version's when named", async () => {
	const { bench, send } = await comparedBench(6);
	benches.push(bench);
	await send("shorter");
	const ask = (args: string[]) =>
		humanVerb(
			bench.context as never,
			{
				verb: "human",
				args,
				flags: {},
				folder: ".",
			} as VerbRequest,
		);
	const question = await ask(["which dates matter?"]);
	expect(question.exit).toBe(EXIT.waitingOnHuman);
	const shown = await bench.show("@exp");
	expect(shown.exit).toBe(EXIT.done);
	expect(shown.text).toContain("human needed: asked: which dates matter?");
	expect((await waitedOnHuman(bench.context as never, 10)).exit).toBe(
		EXIT.waitingOnHuman,
	);
	expect(Experiment.briefLine(bench.context as never)).toContain(
		"human needed: asked: which dates matter?",
	);
	await ask([]).catch(() => undefined);
	const onV1 = await ask(["is v1 too short?", "v1"]);
	expect(onV1.text).toContain('v1 "shorter"');
});

test("after a keep replaced by another, only the baseline's keep says unconfirmed; the earlier one is kept, replaced", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("shorter");
	judged(await bench.compare(["v1"]), holds("shorter"));
	await bench.compare(["v1"]);
	await bench.decide(["v1", "keep", "clear +2"], { agreed: "yes" });
	await send("kinder");
	judged(await bench.compare(["v2"]), holds("kinder"));
	await bench.compare(["v2"]);
	await bench.decide(["v2", "keep", "kinder +1"], { agreed: "keep it too" });
	const text = (await bench.show("@exp")).text;
	expect(text).toContain('Unconfirmed: v2 "kinder" is kept.');
	expect(text).toContain('v1 "shorter": kept, replaced by v2');
	expect(text).not.toContain('Unconfirmed: v1 "shorter" is kept');
});

test("--help names the environment the bench reads, GBENCH_ASCII among it, and --version", () => {
	const help = usageText();
	expect(help).toContain("GBENCH_ASCII=1");
	expect(help).toContain("gbench --version");
});

test("the skill's order where the experiment already has an original elsewhere: --from original and --version original find each lab's own", async () => {
	const bench = tagBench();
	benches.push(bench);
	bench.reply((_lab, nth, system = "original") =>
		answered(`${system} answer ${nth}`),
	);
	await bench.experiment(50, "at-end", RUBRIC);
	// another lab's original, sent under the experiment: the original is a version already
	await bench.lab("earlier", "t0", "what is asked");
	await bench.resend({ tag: "t0", n: "1" });
	const cases = ["alpha", "beta"];
	await imported(
		bench,
		cases.map((name) => fileOf(name)),
		{ tag: "t" },
	);
	const from = await imported(
		bench,
		cases.map((name) => fileOf(name, "shorter")),
		{ tag: "t", why: "shorter", from: "original" },
	);
	expect([from.exit, from.text.split("\n")[0]]).toEqual([
		EXIT.done,
		"2 files: 2 labs with a next request from the original: shorter",
	]);
	const sent = await bench.resend({ tag: "t", version: "original", n: "1" });
	expect(sent.exit).toBe(EXIT.done);
	expect(bench.answeredOf("alpha")).toBe(1);
	expect(bench.answeredOf("alpha-2")).toBe(0);
});

test("--again alone never takes two whose comparison is still with its judges: the list says to finish it first", async () => {
	const { bench, send } = await comparedBench(8);
	benches.push(bench);
	await send("shorter");
	await bench.compare(["v1"]);
	await bench.experimentVerb(
		{ rubric: "r.json", agreed: "dates too" },
		JSON.stringify({
			good: [RUBRIC[0], { name: "dates", asks: "Is every date right?" }],
		}),
	);
	const none = await bench.compare([], { again: true });
	expect(none.exit).toBe(EXIT.refused);
	expect(none.text).toContain(
		"compare:1  v1 vs original  whole  rubric 1  still with its judges: finish it first",
	);
});

test("a dry send of a tag names each request it would send: after an import, the newest; the original by --version", async () => {
	const bench = tagBench();
	benches.push(bench);
	await bench.experiment(50, "at-end", RUBRIC);
	const cases = ["rome", "oslo"];
	await imported(
		bench,
		cases.map((name) => fileOf(name)),
		{ tag: "t" },
	);
	await imported(
		bench,
		cases.map((name) => fileOf(name, "shorter")),
		{ tag: "t", why: "shorter" },
	);
	const newest = await bench.resend({ tag: "t", n: "1", dry: true });
	expect(newest.text).toContain("requests: v:rome-2, v:oslo-2");
	const original = await bench.resend({
		tag: "t",
		version: "original",
		n: "1",
		dry: true,
	});
	expect(original.text).toContain("requests: v:rome, v:oslo");
	expect(bench.total()).toBe(0);
});

/** Every row of every table, and every file of every lab's folder: what a dry look must leave as it was. */
function recordsNow(bench: TagBench): string {
	const home = dirname(bench.context.folder as string);
	const [path] = [
		...new Bun.Glob("**/records.sqlite").scanSync({ cwd: home, dot: true }),
	];
	const database = new Database(join(home, path ?? ""), { readonly: true });
	const tables = database
		.query<{ name: string }, []>(
			"SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
		)
		.all()
		.map(({ name }) => [name, database.query(`SELECT * FROM "${name}"`).all()]);
	database.close();
	const files = bench.context.records.labs
		.list()
		.flatMap((lab) =>
			[...new Bun.Glob("**/*").scanSync({ cwd: lab.folder, dot: true })]
				.sort()
				.map((file) => [file, readFileSync(join(lab.folder, file), "utf8")]),
		);
	return JSON.stringify({ tables, files });
}

test("a dry run of every resend form leaves the records and the labs' files exactly as they were", async () => {
	const bench = tagBench();
	benches.push(bench);
	bench.reply((_lab, nth, system = "original") =>
		answered(`${system} answer ${nth}`),
	);
	await bench.experiment(50, "at-end", RUBRIC);
	const cases = ["rome", "oslo"];
	await imported(
		bench,
		cases.map((name) => fileOf(name)),
		{ tag: "t" },
	);
	await imported(
		bench,
		cases.map((name) => fileOf(name, "shorter")),
		{ tag: "t", why: "shorter" },
	);
	await imported(bench, [fileOf("lima")], { tag: "u" });
	const forms: [Record<string, string | boolean>, string[]][] = [
		[{ tag: "t", version: "original", n: "1" }, []],
		[{ tag: "t", n: "1" }, []],
		[{ tag: "t", n: "3", missing: true }, []],
		[{ tag: "u", n: "1" }, []],
		// an original brought in alone, never sent: what --version original would store, stored by none of this
		[{ tag: "u", version: "original", n: "1" }, []],
		[{ n: "1" }, ["rome"]],
		[{ n: "1" }, ["v:rome-2"]],
	];
	const looked = async () => {
		for (const [flags, args] of forms) {
			const before = recordsNow(bench);
			const dry = await bench.resend({ ...flags, dry: true }, args);
			expect([JSON.stringify(flags), args, dry.exit]).toEqual([
				JSON.stringify(flags),
				args,
				EXIT.done,
			]);
			expect(recordsNow(bench)).toBe(before);
		}
	};
	await looked();
	// and once versions were sent: --version by number, alone and with a tag
	await bench.resend({ tag: "t", n: "1" });
	forms.push(
		[{ tag: "t", version: "v1", n: "1" }, []],
		[{ version: "v1", n: "1" }, []],
	);
	await looked();
	expect(bench.total()).toBe(2);
});
