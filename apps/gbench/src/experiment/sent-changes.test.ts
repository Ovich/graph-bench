// What changed in what each model call was sent, said by every `show` of a pair: the lines changed alone, words passed on
// from an earlier answer under that call's number and said once.
import { expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { VerbRequest } from "@graph-bench/contracts";
import { showComparisonAnswer } from "../compare";
import { sentData, sentLines, withSentOfPair } from "./sent-changes";
import { type Shop, shopWith } from "./shop.fixture";
import type { CaseShown } from "./show-case";
import { showExperiment } from "./show-verb";

setDefaultTimeout(60_000);

const call = (node: string, content?: unknown, answer = "fine") => ({
	node,
	step: node,
	...(content === undefined ? {} : { request: [{ role: "user", content }] }),
	response: { content: answer },
});
const textOf = (its: object[], original: object[]) =>
	sentLines({
		version: "v1",
		reference: "original",
		sample: { calls: its },
		against: { calls: original },
	} as unknown as CaseShown).join("\n");

const prompt = (line: string, at: number, length = 3_000) =>
	Array.from({ length }, (_, k) => (k === at ? line : `rule ${k}`)).join("\n");

test("a line changed in a long prompt is that line alone, both sides' in the same order, fast; the others counted in one line", () => {
	const started = performance.now();
	const text = textOf(
		[call("read", "same"), call("write", prompt("be kind", 1_500))],
		[call("read", "same"), call("write", prompt("be brief", 1_500))],
	);
	expect(performance.now() - started).toBeLessThan(2_000);
	expect(text).toBe(
		[
			"  Sent: original vs v1 · 1 of 2 calls changed",
			"    call 2 write · +1 -1",
			"      - be brief",
			"      + be kind",
			"    1 unchanged (1)",
		].join("\n"),
	);
});

test("two lines far apart in a long prompt stay two lines", () => {
	const both = (word: string) =>
		prompt(`${word} first`, 0).replace("rule 2999", `${word} last`);
	const text = textOf(
		[call("write", both("new"))],
		[call("write", both("old"))],
	);
	expect(text).toContain("call 1 write · +2 -2");
});

test("no call changed: the head alone; a call one side alone made and one not recorded are said; the original alone has none", () => {
	expect(textOf([call("write", "a")], [call("write", "a")])).toBe(
		"  Sent: original vs v1 · 0 of 1 call changed",
	);
	expect(
		textOf(
			[call("write"), call("check", "b")],
			[call("read", "a"), call("write", "a")],
		),
	).toBe(
		[
			"  Sent: original vs v1 · 0 of 1 call changed · 1 only in original · 1 only in v1",
			"    original's call 1 read · only in original",
			"    call 1 write, original's call 2 · v1's request not recorded",
			"    call 2 check · only in v1",
		].join("\n"),
	);
	expect(
		sentLines({
			version: "original",
			reference: "original",
			sample: { calls: [call("write", "a")] },
			against: { calls: [call("write", "b")] },
		} as unknown as CaseShown),
	).toEqual([]);
});

test("words passed on from an earlier answer: under its number, said once, a mixed block told apart, on both sides", () => {
	const lines = (word: string) => [
		`${word} led a team of four engineers`,
		`${word} shipped the "billing" service`,
	];
	const side = (word: string) => {
		const [one = "", two = ""] = lines(word);
		const listed = `Lines:\n- ${one}\n- ${two}`;
		return [
			call("draft", "write it", JSON.stringify({ lines: lines(word) })),
			call(
				"check",
				listed,
				`${word} verdict: the first line holds up well\nok`,
			),
			call("check", listed),
			call(
				"merge",
				`All:\n[experience/e1/1] ${one}\n[experience/e1/2] ${two}\n${word} verdict: the first line holds up well\n${word} rule of the version`,
			),
		];
	};
	expect(textOf(side("New"), side("Old"))).toBe(
		[
			"  Sent: original vs v1 · 3 of 4 calls changed",
			"    call 2 check · +2 -2",
			"      from call 1:",
			"        - - Old led a team of four engineers",
			'        - - Old shipped the "billing" service"',
			"        + - New led a team of four engineers",
			'        + - New shipped the "billing" service"',
			"    call 3 check · +2 -2",
			"      - 2 lines from call 1, shown above",
			"      + 2 lines from call 1, shown above",
			"    call 4 merge · +4 -4",
			"      - 2 lines from call 1, shown above",
			"      from call 2:",
			"        - Old verdict: the first line holds up well",
			'      - Old rule of the version"',
			"      + 2 lines from call 1, shown above",
			"      from call 2:",
			"        + New verdict: the first line holds up well",
			'      + New rule of the version"',
			"    1 unchanged (1)",
		].join("\n"),
	);
});

const show = (shop: Shop, address: string, flags = {}) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [address],
		flags,
		folder: shop.folder,
	} as VerbRequest);

test("from the command line: the case, the call, --calls, --against a version never judged against, --json; the judges never read it", async () => {
	const shop = shopWith();
	shop.ways.requestOf = (version) => [
		{ role: "system", content: `Be brief.\nSENT-BY ${version}` },
	];
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	await shop.judged(shop.tryIt(shop.worktree("b", "it comes")));
	const [name = ""] = shop.cases();
	const one = show(shop, `v1/${name}/2`);
	expect(one.text.indexOf("Sent: original vs v1 · 1 of 1 call changed")).toBe(
		one.text.indexOf("\n  v1 against original\n") +
			"\n  v1 against original\n  ".length,
	);
	// a pair says that it changed, and the line that shows it
	expect(one.text).toContain(`changed: gbench show v1/${name}/2 --sent\n`);
	expect(one.text).not.toContain("SENT-BY");
	expect(show(shop, `v1/${name}/2`, { sent: true }).text).toContain(
		'      - SENT-BY original"\n      + SENT-BY v1"',
	);
	expect(show(shop, "v1", { sent: true }).text).toContain(
		"\nwrite · changed in all 6 cases\n  - SENT-BY original\n  + SENT-BY v1",
	);
	expect(one.data).toMatchObject({
		sent: { against: "original", version: "v1", changed: 1, of: 1 },
	});
	const alone = show(shop, `v1/${name}/2/1`).text;
	expect(alone.indexOf("      + SENT-BY v1")).toBeLessThan(
		alone.indexOf("\n  sent\n"),
	);
	expect(show(shop, `v1/${name}/2`, { calls: true }).text).toContain(
		"Sent: original vs v1",
	);
	const never = show(shop, `v2/${name}/2`, { against: "v1" });
	expect(never.exit).toBe(0);
	expect(never.text).toContain("no judge has answered v2 against v1");
	const [, whole] =
		/changed: gbench show (\S+ --against v1 --sent)\n/.exec(never.text) ?? [];
	expect(whole).toBe(`v2/${name}/2 --against v1 --sent`);
	expect(
		show(shop, `v2/${name}/2`, { against: "v1", sent: true }).text,
	).toContain('      - SENT-BY v1"\n      + SENT-BY v2"');
	for (const address of [`original/${name}`, `original/${name}/1/1`])
		expect(show(shop, address).text).not.toContain("Sent:");
});

test("the judges' files hold nothing of what was sent, and reading it changes none", async () => {
	const shop = shopWith();
	shop.ways.requestOf = (version) => `SENT-BY ${version}`;
	await shop.start();
	const line = shop.tryIt(shop.worktree("a", "Monday it comes"));
	const files = await shop.judging();
	await line;
	const read = () => files.map((file) => readFileSync(file, "utf8"));
	const before = read();
	expect(before.length).toBeGreaterThan(0);
	expect(show(shop, `v1/${shop.cases()[0]}`, { sent: true }).text).toContain(
		"SENT-BY v1",
	);
	expect(read()).toEqual(before);
	expect(before.join("\n")).not.toContain("SENT-BY");
});

test("--json carries every changed line with the call it came from", () => {
	const side = (word: string) => [
		call("draft", "go", `${word} words passed to the next call`),
		call("check", `${word} words passed to the next call`),
	];
	const { sent } = sentData({
		version: "v1",
		reference: "original",
		sample: { calls: side("New") },
		against: { calls: side("Old") },
	} as unknown as CaseShown);
	expect(sent?.calls[1]?.lines[1]).toMatchObject({ mark: "+", from: 1 });
	expect(sent?.calls[1]?.lines[1]).not.toHaveProperty("carries");
});

test("show compare:<n>/p<k>: what its checks found and its judges answered, each side named, then the same section", async () => {
	const shop = shopWith();
	shop.ways.requestOf = (version) => `SENT-BY ${version}`;
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday it comes")));
	const comparison = shop.records.comparisons
		.of(1)
		.find(({ setup }) => setup.a !== setup.b);
	const address = `compare:${comparison?.n}/${comparison?.setup.pairs[0]?.id}`;
	const read = () =>
		withSentOfPair(
			shop.records,
			address,
			showComparisonAnswer(shop.context, address),
		);
	const shown = read();
	const [head, ...rest] = shown.text.split("\n");
	expect(head).toContain(`${address} · case `);
	expect(rest.slice(0, 3)).toEqual([
		"  length · original: passes · found: 6 words, 2-12 asked",
		"  length · v1: passes · found: 4 words, 2-12 asked",
		// which one was shown first is by lot
		expect.stringMatching(
			/^ {2}says when · (original|v1) shown first: v1 better · reasoning: by rule$/,
		),
	]);
	expect(rest.slice(-4)).toEqual([
		"  Sent: original vs v1 · 1 of 1 call changed",
		"    call 1 write · +1 -1",
		"      - SENT-BY original",
		"      + SENT-BY v1",
	]);
	expect(rest.length).toBeGreaterThan(4);
	expect(shown.data).toMatchObject({ pair: {}, sent: { changed: 1 } });
	// a comparison alone, and a pair it has not, are as they were
	for (const other of [`compare:${comparison?.n}`, "compare:1/p99"]) {
		const answer = showComparisonAnswer(shop.context, other);
		expect(withSentOfPair(shop.records, other, answer)).toBe(answer);
	}
});
