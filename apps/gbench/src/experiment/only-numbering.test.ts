// C3-1 (T16, V5-8): full tries and `--only` looks interleaved, as the client's exp:3 had them: `finish v<n>` places exactly
// the experiment's own v<n>; a version only looked at is shown by its short commit, never a full try's number, and that
// word reads back to it; the report names them the same way.
import { expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { VerbRequest } from "@graph-bench/contracts";
import { showAnyVerb } from "../instance/verb-forms";
import { git } from "../lib/git-fixture";
import { finishVerbOf } from "./finish-verb";
import { shopWith } from "./shop.fixture";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";

setDefaultTimeout(180_000);

const REPLIES = [
	"Monday it comes, thank you",
	"it comes Monday, thanks",
	"your order comes Monday",
	"Monday, with thanks",
];

const shortCommitOf = (folder: string) =>
	git(folder, "rev-parse", "--short=7", "HEAD");

async function interleaved() {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const firstCase = "r1";
	const line = (verb: string, typed: string, flags = {}) =>
		({
			verb,
			args: [resolve(shop.folder, typed)],
			typed,
			flags,
			folder: shop.folder,
		}) as VerbRequest;
	const tryIt = inOwnNumbers(tryVerbOf(shop.ways));
	const looks: { commit: string; text: string; next: string[] }[] = [];
	for (const [at, reply] of REPLIES.entries()) {
		// an `--only` look at a commit of its own before each full try
		const look = shop.worktree(`look${at}`, `look ${at}`);
		const looked = await shop.judged(
			tryIt(shop.context, line("try", look, { only: firstCase })),
		);
		looks.push({
			commit: shortCommitOf(look),
			text: looked.text,
			next: looked.next,
		});
		await shop.judged(
			tryIt(
				shop.context,
				line("try", shop.worktree(`full${at}`, reply), { cases: "6" }),
			),
		);
	}
	return { shop, line, tryIt, looks, firstCase };
}

test("finish v<n> places the experiment's own v<n>; the --only looks never joined and the report numbers as the verbs do", async () => {
	const { shop, line, looks } = await interleaved();
	const finish = inOwnNumbers(finishVerbOf(shop.ways));
	const answer = await shop.judged(
		finish(shop.context, line("finish", "v3", { confirm: true, cases: "all" })),
	);
	expect(answer.text).toStartWith(`v3 · it says: ${REPLIES[2]}`);
	expect(answer.text).not.toMatch(/look \d/);
	const [experiment] = shop.records.experiments.list();
	expect(
		experiment?.setup.versions.filter(
			(name) => !shop.records.versions.get(name)?.original,
		),
	).toHaveLength(4);
	const report = readFileSync(
		(answer.data as { report: string }).report,
		"utf8",
	);
	expect(report).not.toMatch(/\bv[5-9]\b/);
	for (const { commit } of looks) expect(report).not.toContain(commit);
});

test("an --only look is shown by its short commit, never a full try's number, and that word reads back to it", async () => {
	const { shop, line, tryIt, looks, firstCase } = await interleaved();
	for (const [at, { commit, text, next }] of looks.entries()) {
		expect(text).toStartWith(`${commit} · it says: look ${at}`);
		expect(text).not.toMatch(/\bv\d+\b/);
		expect(next).toEqual([`gbench try ${commit}`]);
	}
	const second = looks[1]?.commit as string;
	const again = await shop.judged(
		tryIt(shop.context, line("try", second, { only: firstCase })),
	);
	expect(again.text).toStartWith(`${second} · it says: look 1`);
	const shown = await showAnyVerb(shop.context, {
		verb: "show",
		args: [`${second}/${firstCase}`],
		flags: {},
		folder: shop.folder,
	} as VerbRequest);
	expect(shown.text).toContain("look 1");
	expect(shown.text).toContain(`${second}/r`);
	expect(shown.text).not.toMatch(/\bv\d+\b/);
	// tried in full, it takes the next number
	const full = await shop.judged(tryIt(shop.context, line("try", second)));
	expect(full.text).toStartWith("exp:1 · v5 ");
	expect(full.text).not.toContain(second);
});

test("a version only looked at: which address opens it, said by the look and where a number is typed for it; its --json is a judged replay's", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.start();
	const tryIt = (typed: string, flags = {}) =>
		shop.judged(
			inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
				verb: "try",
				args: [resolve(shop.folder, typed)],
				typed,
				flags,
				folder: shop.folder,
			} as VerbRequest),
		);
	const show = (address: string) =>
		showAnyVerb(shop.context, {
			verb: "show",
			args: [address],
			flags: {},
			folder: shop.folder,
		} as VerbRequest);
	await tryIt(shop.worktree("a", "Monday it comes"), { cases: "6" });
	const work = shop.worktree("b", "it comes Monday, thanks");
	const commit = shortCommitOf(work);
	const look = await tryIt(work, { only: "r1" });
	expect(look.text).toContain(
		`\n  no version number before a try without --only: its address is ${commit}, and stays one after\n`,
	);
	for (const [typed, opens] of [
		["v2/r1", `${commit}/r1`],
		["v2/r2", commit],
		["exp:1/v2/r1", `exp:1/${commit}/r1`],
	] as const) {
		const refused = await show(typed);
		expect(refused.exit).toBe(2);
		expect(refused.text).toBe(
			`exp:1 has no v2: its versions: original, v1; ${commit}, tried with --only alone, has no number before a try without it: read it by that commit`,
		);
		expect(refused.next).toEqual([`gbench show ${opens}`]);
		expect((await show(opens)).exit).toBe(0);
	}
	const { version, ...shown } = look.data as Record<string, unknown>;
	expect(version).toBe(commit);
	expect(shown).toEqual((await show(`${commit}/r1`)).data as typeof shown);
	await tryIt(work, { cases: "6" });
	const judged = (await show("v2/r1")).data as typeof shown;
	expect(Object.keys(judged)).toEqual(Object.keys(shown));
	expect(Object.keys(judged.sample ?? {})).toEqual(
		Object.keys(shown.sample ?? {}),
	);
	expect(await show(`${commit}/r1`)).toEqual(await show("v2/r1"));
	// one with a number is looked at under it
	expect((await tryIt(work, { only: "r1" })).text).not.toContain(
		"no version number",
	);
});
