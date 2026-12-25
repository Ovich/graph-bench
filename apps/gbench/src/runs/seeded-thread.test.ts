// V1-52: `run --seed … --thread <id>` names the thread the server makes, which takes a UUID only: any other id is
// refused before anything is sent, with one to use.
import { afterAll, expect, test } from "bun:test";
import { shopWith } from "../experiment/shop.fixture";
import { linesByKind } from "../lib/cli-output";
import { runVerb } from "./run-verbs";

const opened: { close(): void }[] = [];
afterAll(() => {
	for (const records of opened) records.close();
});

test("run --seed --thread with an id that is no UUID is refused, saying the server's rule and a UUID to use", async () => {
	const { records, context } = shopWith();
	opened.push(records);
	const url = "http://127.0.0.1:47818";
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	const answer = await runVerb(context, {
		verb: "run",
		args: ["shop"],
		flags: { seed: "seed.json", thread: "probe-thread-1" },
		folder: context.folder,
		inputText: "{}",
		seedText: '[{"namespace":["documents","u1"],"key":"cv","value":1}]',
	});
	expect(answer.exit).toBe(2);
	expect(answer.text).toContain(
		'--thread must be a UUID (the server\'s rule), not "probe-thread-1"',
	);
	expect(answer.next[0]).toMatch(
		/^the same line with --thread [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
	);
	expect(answer.next).not.toContain("gbench doctor");
});

test("T122: run --seed with a run not there offers the same line with the run meant; a seed file not there says so, its fill keeping the line", async () => {
	const { records, context } = shopWith();
	opened.push(records);
	const url = "http://127.0.0.1:47818";
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	const run = (seed: string) =>
		runVerb(context, {
			verb: "run",
			args: ["shop"],
			flags: { seed, "input-file": "in.json" },
			folder: context.folder,
			inputText: "{}",
		});
	const [first] = records.runs.list({ graphId: "shop", limit: 1 });
	const guessed = await run(`shop/${first?.name}9`);
	expect(guessed.exit).toBe(2);
	expect(guessed.next).toEqual([
		`gbench run shop --seed shop/${first?.name} --input-file in.json`,
	]);
	const missing = await run("seeds/u3.json");
	expect(missing.text).toContain("--seed: no file seeds/u3.json");
	expect(missing.next).toEqual([
		"fill: gbench run shop --seed '<file>' --input-file in.json",
	]);
});

test("c1v1-1: run --seed's did-you-mean keeps every word of the line as the CLI hands it (--input-file read, --input, --thread), the seed alone changed", async () => {
	const { records, context } = shopWith();
	opened.push(records);
	const url = "http://127.0.0.1:47818";
	records.servers.upsert({ url, language: "js", state: "up" });
	records.graphs.upsert({ graphId: "shop", url, language: "js", state: "up" });
	const [first] = records.runs.list({ graphId: "shop", limit: 1 });
	const thread = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";
	const typed = `shop/${first?.name}9`;
	// as main.ts hands it: --input-file read into inputText and taken out of the flags, the line as typed kept
	const fromFile = await runVerb(context, {
		verb: "run",
		args: ["shop"],
		flags: { seed: typed, thread },
		folder: context.folder,
		inputText: "{}",
		inputFile: "in.json",
		command: `gbench run shop --input-file C:/work/in.json --seed ${typed} --thread ${thread}`,
	});
	expect(fromFile.next).toEqual([
		`gbench run shop --input-file C:/work/in.json --seed shop/${first?.name} --thread ${thread}`,
	]);
	const inline = await runVerb(context, {
		verb: "run",
		args: ["shop"],
		flags: { seed: typed, input: '{"topic":"x"}' },
		folder: context.folder,
		command: `gbench run shop --input '{"topic":"x"}' --seed ${typed}`,
	});
	expect(inline.next).toEqual([
		`gbench run shop --input '{"topic":"x"}' --seed shop/${first?.name}`,
	]);
	// V4-2: printed, the inline JSON is given from a file, so the line runs in Windows PowerShell 5.1 too
	expect(linesByKind(inline, ["run", "shop"])).toMatchObject({
		next: [],
		fill: [`gbench run shop --input-file '<path>' --seed shop/${first?.name}`],
	});
});
