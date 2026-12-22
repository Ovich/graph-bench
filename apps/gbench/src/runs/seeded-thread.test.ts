// V1-52: `run --seed … --thread <id>` names the thread the server makes, which takes a UUID only: any other id is
// refused before anything is sent, with one to use.
import { afterAll, expect, test } from "bun:test";
import { shopWith } from "../experiment/shop.fixture";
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
