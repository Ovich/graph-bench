// What a version is (the compare spec §1): one --why on all its cases, the original, and the case each lab is.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import { Experiment } from "../experiment";
import {
	versionOfVariant,
	versionsOf,
} from "../experiment/experiment-versions";
import { labVerb } from "../lab";
import { RUBRIC } from "./compare-bench";
import { type TagBench, tagBench } from "./tag-unit-bench";

const benches: TagBench[] = [];
const made = () => {
	const bench = tagBench();
	benches.push(bench);
	return bench;
};
afterEach(() => {
	for (const bench of benches.splice(0)) bench.end();
});
const versions = (bench: TagBench) => {
	const experiment = bench.context.records.experiments.get(1);
	if (!experiment) throw new Error("no experiment");
	return [...versionsOf(bench.context as never, experiment).values()].map(
		(version) => [
			version.name,
			Object.fromEntries(
				[...version.cases].map(([of, variant]) => [of, variant.name]),
			),
		],
	);
};

test("one lab a case: the original first, then each --why on its cases, the newest request of a case", async () => {
	const bench = made();
	await bench.lab("c1", "t");
	await bench.lab("c2", "t");
	// the original's free tries, older than the experiment
	await bench.resend({ tag: "t", n: "1" });
	await bench.experiment(50);
	await bench.lab("c1", "t", "shorter");
	await bench.lab("c2", "t", "shorter");
	await bench.resend({ tag: "t", n: "1", why: "shorter" });
	await bench.lab("c2", "t", "shorter still");
	await bench.resend({ tag: "t", n: "1", why: "shorter" });
	expect(versions(bench)).toEqual([
		["the original", { c1: "c1", c2: "c2" }],
		["shorter", { c1: "c1-2", c2: "c2-3" }],
	]);
	const experiment = bench.context.records.experiments.get(1);
	expect(
		experiment &&
			versionOfVariant(bench.context as never, experiment, "c2-2")?.name,
	).toBe("shorter");
});

test("labs of its own for each version: --case says the case, and a first request with words of its own is that version", async () => {
	const bench = made();
	await bench.experiment(50);
	for (const [run, why] of [
		["old", "today's"],
		["new", "the new one"],
	] as const) {
		for (const of of ["c1", "c2"]) {
			await bench.lab(`${run}-${of}`, run);
			bench.context.records.labs.setCase(`${run}-${of}`, of);
		}
		await bench.resend({ tag: run, n: "1", why });
	}
	expect(versions(bench)).toEqual([
		["today's", { c1: "old-c1", c2: "old-c2" }],
		["the new one", { c1: "new-c1", c2: "new-c2" }],
	]);
});

test("a lab opened on a variant is the case that variant's lab is", async () => {
	const bench = made();
	await bench.experiment(50);
	await bench.lab("c1", "t");
	await bench.resend(
		{ n: "1", why: "hotter", set: "params.json:max_tokens=50" },
		["c1"],
	);
	await bench.labOn("v:c1-2", "other");
	await bench.resend(
		{ n: "1", why: "hotter still", set: "params.json:max_tokens=60" },
		["other"],
	);
	expect(versions(bench).at(-1)).toEqual([
		"hotter still",
		{ c1: expect.stringMatching(/^other/) },
	]);
});

test("the same words on a lab's first request and on its edit: the first is the original", async () => {
	const bench = made();
	await bench.experiment(50);
	await bench.lab("c1", "t");
	// the edit sends the original first, with the same words
	await bench.resend(
		{ n: "1", why: "hotter", set: "params.json:max_tokens=50" },
		["c1"],
	);
	expect(versions(bench)).toEqual([
		["the original", { c1: "c1" }],
		["hotter", { c1: "c1-2" }],
	]);
});

test("a version's number: by the order they were first sent, kept when one is sent again and when a lab is gone, and typed", async () => {
	const bench = made();
	await bench.experiment(50);
	const numbers = () => {
		const experiment = bench.context.records.experiments.get(1);
		if (!experiment) throw new Error("no experiment");
		return [...versionsOf(bench.context as never, experiment).values()].map(
			({ label, number }) => [label, number],
		);
	};
	for (const name of ["a", "b"]) await bench.lab(name, name);
	await bench.resend({ n: "1" }, ["a"]);
	const send = (lab: string, why: string, tokens: number) =>
		bench.resend({ n: "1", why, set: `params.json:max_tokens=${tokens}` }, [
			lab,
		]);
	await send("b", "shorter", 50);
	await send("a", "kinder", 60);
	await send("a", "v9 of the prompt", 70);
	const first = [
		["the original", undefined],
		['v1 "shorter"', 1],
		['v2 "kinder"', 2],
		['v3 "v9 of the prompt"', 3],
	];
	expect(numbers()).toEqual(first);
	// the oldest sent again, on another case: nothing moves
	await send("a", "shorter", 50);
	expect(numbers()).toEqual(first);
	expect((await bench.experimentVerb({ baseline: "v2" })).text).toContain(
		'the baseline is now v2 "kinder"',
	);
	// a lab whose versions are gone takes their numbers with it; the next version never takes one of theirs
	const { Database } = await import("bun:sqlite");
	const path = join(
		bench.context.records.project.recordsFolder,
		"records.sqlite",
	);
	const database = new Database(path);
	database.run("DELETE FROM tries WHERE variant LIKE 'a%'");
	database.run("DELETE FROM variants WHERE lab = 'a'");
	database.close();
	await send("b", "calmer", 80);
	expect(numbers()).toEqual([
		["the original", undefined],
		['v1 "shorter"', 1],
		['v4 "calmer"', 4],
	]);
});

// ── on one case a version has one request ──

const importedAs = (
	bench: TagBench,
	name: string,
	of: string,
	system: string,
) =>
	labVerb(
		bench.context as never,
		{
			verb: "lab",
			args: [],
			flags: { "from-request": `${name}.json`, as: name, case: of },
			folder: "x",
			inputText: JSON.stringify({
				model: "claude-haiku-5-5",
				max_tokens: 100,
				system,
				messages: [{ role: "user", content: "q" }],
			}),
		} as never,
	);

test("two labs of one case whose originals differ: the later one counts as its own case, and it is said", async () => {
	const bench = made();
	await bench.experiment(50, "at-end", RUBRIC);
	await importedAs(bench, "a1", "c1", "today's prompt");
	await importedAs(bench, "b1", "c1", "an older prompt");
	await importedAs(bench, "d1", "c1", "today's prompt");
	for (const lab of ["a1", "b1", "d1"]) await bench.resend({ n: "1" }, [lab]);
	await importedAs(bench, "a1", "c1", "a shorter prompt");
	await bench.resend({ n: "1", why: "shorter" }, ["a1"]);
	// the same request twice is one original, its newest; the other one stands apart
	expect(versions(bench)).toEqual([
		["the original", { c1: "d1", "own-b1": "b1" }],
		["shorter", { c1: "a1-2" }],
	]);
	const said =
		"the original of b1 is another request than a1's: b1 counts as its own case, not c1";
	expect((await bench.show("exp:1")).text).toContain(said);
	// each lab by the case its pairs say
	const cases = () =>
		Object.fromEntries(
			Experiment.detail(bench.context as never, "exp:1")?.calls.map((each) => [
				each.lab,
				each.case,
			]) ?? [],
		);
	expect(cases()).toEqual({ a1: "c1", b1: "own-b1", d1: "c1" });
	bench.context.records.labs.setCase("d1", "d1");
	expect(cases().d1).toBeUndefined();
	bench.context.records.labs.setCase("d1", "c1");
	const compared = await bench.compare(["v1"]);
	expect(compared.text).toContain(said);
	expect(compared.data).toMatchObject({ casesShared: 1 });
});

test("an equal --why on another request in another lab of the case: the later lab stands apart; within one lab the newest is read", async () => {
	const bench = made();
	await bench.experiment(50);
	await importedAs(bench, "a1", "c1", "one wording");
	await importedAs(bench, "b1", "c1", "another wording");
	for (const lab of ["a1", "b1"])
		await bench.resend({ n: "1", why: "shorter" }, [lab]);
	expect(versions(bench)).toEqual([["shorter", { c1: "a1", "own-b1": "b1" }]]);
	expect((await bench.show("exp:1")).text).toContain(
		`the "shorter" of b1 is another request than a1's: b1 counts as its own case, not c1`,
	);
});

test("an import that would put two originals on one case: refused, both named, nothing written", async () => {
	const bench = made();
	await bench.experiment(50);
	await importedAs(bench, "a1", "c1", "today's prompt");
	await importedAs(bench, "b1", "c2", "an older prompt");
	for (const lab of ["a1", "b1"]) await bench.resend({ n: "1" }, [lab]);
	const { labs, variants } = bench.context.records;
	const refused = await importedAs(bench, "b1", "c1", "a new prompt");
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain(
		"the original of b1 is another request than a1's",
	);
	expect(refused.text).toContain("nothing was written");
	expect(variants.ofLab("b1")).toHaveLength(1);
	expect(labs.get("b1")?.source.case).toBe("c2");
	// a case where nothing else is asked is free
	expect((await importedAs(bench, "b1", "c3", "a new prompt")).exit).toBe(0);
	expect(labs.get("b1")?.source.case).toBe("c3");
});

test("a lab opened on a variant brings no other original: its first request is its first edit", async () => {
	const bench = made();
	await bench.experiment(50);
	await bench.lab("c1", "t");
	await bench.resend(
		{ n: "1", why: "hotter", set: "params.json:max_tokens=50" },
		["c1"],
	);
	await bench.labOn("v:c1-2", "other");
	expect((await bench.resend({ n: "1" }, ["other"])).exit).toBe(2);
	await bench.resend(
		{ n: "1", why: "hotter still", set: "params.json:max_tokens=60" },
		["other"],
	);
	expect(versions(bench)[0]).toEqual(["the original", { c1: "c1" }]);
	expect((await bench.show("exp:1")).text).not.toContain("its own case");
});

test("no shared case: the three versions that share most, the line for the best, and two ways out", async () => {
	const bench = made();
	await bench.experiment(50, "at-end", RUBRIC);
	await bench.lab("c9", "nine");
	await bench.resend({ n: "1" }, ["c9"]);
	// five versions on labs whose first request is already one of them
	for (const [at, words] of [
		"one",
		"two",
		"three",
		"four",
		"five",
		"six",
	].entries())
		for (const of of ["c1", "c2", "c3"].slice(0, at === 1 ? 3 : 2)) {
			await bench.lab(of, "t", words);
			await bench.resend({ n: "1", why: words }, [of]);
		}
	const refused = await bench.compare(["v1"]);
	expect(refused.exit).toBe(2);
	expect(refused.text).toContain(
		"v1 shares most with v2 (2), v3 (2), v4 (2), and 2 more",
	);
	expect(refused.next).toEqual([
		"gbench compare v1 v2",
		"gbench lab --from-request '<folder>' --tag '<tag>' --why one",
		"gbench decide v1 keep '<reason>' --agreed '<their words>'",
	]);
	// decide sends to that line, and its last way out is open
	const decided = await bench.decide(["v1", "keep", "better"]);
	expect(decided.next).toEqual(["gbench compare v1"]);
	expect(
		(await bench.decide(["v1", "keep", "better"], { agreed: "keep it" })).exit,
	).toBe(0);
});

test("show names three cases of many and how many more; --all names them all", async () => {
	const bench = made();
	await bench.experiment(50);
	const names = ["c1", "c2", "c3", "c4", "c5", "c6"];
	for (const name of names) await bench.lab(name, "t");
	await bench.resend({ tag: "t", n: "1" });
	for (const name of names) await bench.lab(name, "t", "shorter");
	await bench.resend({ tag: "t", n: "1", why: "shorter" });
	const casesLine = async (flags = {}) =>
		(await bench.show("exp:1", flags)).text
			.split("\n")
			.find((line) => line.trim().startsWith("cases:"));
	// as the page, the versions' lines; their cases are --all's
	expect(await casesLine()).toBeUndefined();
	expect(await casesLine({ all: true })).toContain("v:c1-2");
});

test("show v1, as the page and the human say it: that version, said first; a graph or a lab of that name comes before it", async () => {
	const bench = made();
	await bench.experiment(50);
	for (const name of ["c1", "c2"]) await bench.lab(name, "t");
	await bench.resend({ tag: "t", n: "1" });
	for (const name of ["c1", "c2"]) await bench.lab(name, "t", "shorter");
	await bench.resend({ tag: "t", n: "1", why: "shorter" });
	const variant = Object.values(versions(bench)[1]?.[1] ?? {}).at(-1);
	const said = `v1 "shorter" of exp:1: its newest request, one of 2, v:${variant}`;
	// alone or with --diff it is the version as the page opens it; with a flag of v:<variant>, its newest request
	const page = await bench.show("v1");
	expect(page.text).toMatch(
		/^v1 "shorter" · made from original · 2 cases · 2 samples/,
	);
	const reads: Record<string, boolean>[] = [{ answers: true }, { brief: true }];
	for (const flags of reads) {
		const shown = await bench.show("v1", flags);
		const same = await bench.show(`v:${variant}`, flags);
		expect(shown.exit).toBe(0);
		expect(shown.text).toBe(`${said}\n${same.text}`);
	}
	// no such version: as before
	const none = await bench.show("v9");
	expect(none.exit).toBe(2);
	expect(none.text).toContain("no v9 in exp:1 (v1)");
	// the last ended one answers where none is open
	await bench.experimentVerb({ end: true });
	expect((await bench.show("v1")).text).toMatch(
		/^v1 "shorter" · made from original/,
	);
	// the name is a graph's
	bench.context.records.graphs.upsert({
		graphId: "v1",
		url: "http://localhost:1",
		language: "js",
		state: "up",
	});
	const graph = await bench.show("v1");
	expect(graph.text).not.toContain("its newest request");
	expect(graph.next.at(-1)).toBe(`gbench show v:${variant}`);
	bench.context.records.graphs.remove("v1");
	// or a lab's
	await bench.lab("v1", "t");
	const lab = await bench.show("v1");
	expect(lab.text).not.toContain("its newest request");
	expect(lab.next.at(-1)).toBe(`gbench show v:${variant}`);
});

test("labs of its own for each version: show lists each first request sent with words as its version, and the money adds up", async () => {
	const bench = made();
	await bench.experiment(50);
	for (const [run, why] of [
		["old", "today's"],
		["new", "the new one"],
	] as const) {
		for (const of of ["c1", "c2"]) await bench.lab(`${run}-${of}`, run);
		await bench.resend({ tag: run, n: "2", why });
	}
	await bench.lab("c3", "plain");
	await bench.resend({ tag: "plain", n: "1" });
	const detail = Experiment.detail(bench.context as never, "exp:1");
	const { text } = await bench.show("exp:1", { all: true });
	const sums = [
		...text.matchAll(
			/^(?:sent: 2 versions|original: .*calls?) {2}\$([\d.]+)/gm,
		),
	].map(([, dollars]) => Number(dollars));
	expect(sums).toHaveLength(2);
	expect(sums.reduce((sum, each) => sum + each, 0)).toBeCloseTo(
		detail?.spent ?? 0,
		6,
	);
	expect(text).toContain("today's");
	expect(text).toContain("the new one");
	// the page reads the same: only the one sent without words is the original's
	const originals = detail?.calls.flatMap(({ rounds }) =>
		rounds.filter((round) => round.baseline).map(({ lab }) => lab),
	);
	expect(originals).toEqual(["c3"]);
});
