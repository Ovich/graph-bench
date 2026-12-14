// What a version is (the compare spec §1): one --why on all its cases, the original, and the case each lab is.
import { afterEach, expect, test } from "bun:test";
import { join } from "node:path";
import {
	versionOfVariant,
	versionsOf,
} from "../experiment/experiment-versions";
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
	expect((await bench.experimentVerb({ against: "v2" })).text).toContain(
		'the one to beat is now v2 "kinder"',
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
