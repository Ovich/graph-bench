// V5-8 (T16, SH3-1's cause): a bare version a verb is given while an experiment runs is that experiment's own, whatever
// an earlier one kept under the same name; one reading for every verb that takes one, `inOwnNumbers`, as the instance
// routes them, words typed as the CLI sends them (`main.ts`: start, try and finish get the path and the word as typed).
import { expect, setDefaultTimeout, test } from "bun:test";
import { resolve } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import { showAnyVerb } from "../instance/verb-forms";
import { finishVerbOf } from "./finish-verb";
import { FILE, shopWith } from "./shop.fixture";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";

setDefaultTimeout(120_000);

const FIRST = "Monday it comes, thank you";
const OWN = "it comes Monday, thanks";

/** exp:1 ended on its v1; exp:2 running, its own v1 (kept v2) another commit. */
async function secondRunning() {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	await shop.judged(shop.confirm(worktree));
	await shop.finish();
	shop.record(24);
	shop.write(FILE.replace("recording:1", "recording:2"));
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("b", OWN)));
	expect(shop.records.experiments.running()?.n).toBe(2);
	/** As the CLI sends a line: its first word resolved where it was typed, and as typed. */
	const typedLine = (
		verb: string,
		typed: string,
		flags: VerbRequest["flags"] = {},
	) =>
		({
			verb,
			args: [resolve(shop.folder, typed)],
			typed,
			flags,
			folder: shop.folder,
		}) as VerbRequest;
	return { shop, typedLine };
}

test("finish v1 in a running exp:2 finishes its own v1, never exp:1's", async () => {
	const { shop, typedLine } = await secondRunning();
	const finish = inOwnNumbers(finishVerbOf(shop.ways));
	const answer = await shop.judged(
		finish(
			shop.context,
			typedLine("finish", "v1", { confirm: true, cases: "all" }),
		),
	);
	expect(answer.text).toStartWith(`v1 · it says: ${OWN}`);
	expect(answer.text).not.toContain(FIRST);
	expect(shop.records.decisions.of(2).map(({ version }) => version)).toEqual(
		expect.arrayContaining(["v2"]),
	);
});

test("try v1 in a running exp:2 reads its own v1, never exp:1's", async () => {
	const { shop, typedLine } = await secondRunning();
	const tryIt = inOwnNumbers(tryVerbOf(shop.ways));
	const answer = await shop.judged(tryIt(shop.context, typedLine("try", "v1")));
	expect(answer.text).toContain(OWN);
	expect(answer.text).not.toContain(FIRST);
});

test("show v1 and show --against v1 in a running exp:2 read its own v1, never exp:1's", async () => {
	const { shop } = await secondRunning();
	const show = (args: string[], flags: VerbRequest["flags"] = {}) =>
		showAnyVerb(shop.context, {
			verb: "show",
			args,
			flags,
			folder: shop.folder,
		} as VerbRequest);
	const own = await show(["v1"]);
	expect(own.text).toContain(OWN);
	expect(own.text).not.toContain(FIRST);
	const against = await show(["v1"], { against: "v1" });
	expect(against.text).not.toContain(FIRST);
});

test("V5-m2: bare show v2 in a running exp:2 that holds v1 only is refused in its own numbering, never another's v2", async () => {
	const { shop } = await secondRunning();
	const answer = await showAnyVerb(shop.context, {
		verb: "show",
		args: ["v2"],
		flags: {},
		folder: shop.folder,
	} as VerbRequest);
	expect(answer.exit).toBe(2);
	expect(answer.text).toStartWith(
		"exp:2 has no v2: its versions: original, v1",
	);
	expect(answer.text).not.toContain(OWN);
	expect(answer.text).not.toContain(FIRST);
	expect(answer.next).toEqual(["gbench show v1"]);
});
