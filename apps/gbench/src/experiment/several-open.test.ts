// Several experiments open at once: each is the only open one where it is, with its own line at work, judges, original and
// versions' servers; a command says which it is about only while more than one is open.
import { expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	EXIT,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import type { VerbHandler } from "../lib/verb-handler";
import { Records } from "../records";
import { finishVerbOf } from "./finish-verb";
import { judgeVerbOf } from "./judge-verb";
import { Overview } from "./reading/overview";
import { answerJudgeFile, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { startVerb } from "./start-verb";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";
import { inItsExperiment } from "./which-experiment";
import { Work } from "./work";

type Flags = Record<string, string | boolean>;

/** A command as the bench answers it: its experiment found first, then its verb there. */
function typed(
	shop: Shop,
	verb: "start" | "try" | "finish" | "judge" | "show",
	word?: string,
	flags: Flags = {},
): Promise<VerbAnswer> {
	const isPath =
		word !== undefined && /[\\/]/.test(word) && !/^exp:/.test(word);
	const request: VerbRequest = {
		verb,
		args: word ? [isPath ? resolve(shop.folder, word) : word] : [],
		...(word && verb !== "show" && verb !== "judge" ? { typed: word } : {}),
		flags,
		folder: shop.folder,
	};
	const verbs: Record<string, VerbHandler<Records>> = {
		start: startVerb,
		try: tryVerbOf(shop.ways),
		finish: finishVerbOf(shop.ways),
		judge: judgeVerbOf({ answerMs: 2_000, startMs: 150, pollMs: 5 }),
		show: async (context, asked) => showExperiment(context, asked),
	};
	const handler = verbs[verb] as VerbHandler<Records>;
	return inItsExperiment(
		shop.context,
		request,
		["gbench", verb, ...(word ? [word] : [])].join(" "),
		(its, asked) => inOwnNumbers(handler)(its, asked),
	);
}

/** The judging panel of one experiment, until nothing is left: the files it was given. */
async function judging(shop: Shop, exp: number): Promise<string[]> {
	const given: string[] = [];
	for (;;) {
		const answer = await typed(shop, "judge", undefined, { exp: String(exp) });
		const { files } = (answer.data ?? {}) as { files?: string[] };
		for (const file of files ?? []) {
			given.push(file);
			answerJudgeFile(file);
		}
		if (!files && answer.exit === EXIT.done) return given;
	}
}

/** The shop with exp:1 open on its file, exp:2 beside it on another. */
async function twoOpen(): Promise<{ shop: Shop; second: string }> {
	const shop = shopWith();
	expect((await typed(shop, "start", shop.path)).exit).toBe(EXIT.done);
	const second = join(shop.folder, "second.yaml");
	writeFileSync(second, readFileSync(shop.path, "utf8"));
	const beside = await typed(shop, "start", second, { beside: true });
	expect(beside.text).toContain("exp:2 opened");
	expect(beside.text).not.toContain("ends");
	return { shop, second };
}

const statesOf = ({ records }: Shop) =>
	records.experiments.list().map(({ n, state }) => `${n} ${state}`);

test("start --beside leaves the one open; without it, the one open ends as ever", async () => {
	const { shop } = await twoOpen();
	expect(statesOf(shop)).toEqual(["2 running", "1 running"]);
	const third = join(shop.folder, "third.yaml");
	writeFileSync(third, readFileSync(shop.path, "utf8"));
	const { text } = await typed(shop, "start", third);
	expect(text).toContain("exp:1 ends");
	expect(statesOf(shop)).toEqual(["3 running", "2 running", "1 ended"]);
});

test("two tries at once, each judged by its own judging panel: both go to their end, none leaves the other", async () => {
	const { shop } = await twoOpen();
	const [one, two] = [
		shop.worktree("one", "your order comes Tuesday, thank you"),
		shop.worktree("two", "thank you, all is well with it"),
	];
	const tries = Promise.all([
		typed(shop, "try", one, { exp: "1", cases: "4" }),
		typed(shop, "try", two, { exp: "2", cases: "4" }),
	]);
	await Bun.sleep(1);
	const at = [1, 2].map((n) =>
		Records.forExperiment(shop.records, shop.records.experiments.get(n)),
	);
	expect(at.map(Work.isUnderway)).toEqual([true, true]);
	const [answers, first, second] = await Promise.all([
		tries,
		judging(shop, 1),
		judging(shop, 2),
	]);
	for (const { exit, text } of answers) {
		expect(text).not.toContain("another line was typed");
		expect(exit).toBe(EXIT.done);
	}
	// no judge file is given to the other's agent
	expect(first.length).toBeGreaterThan(0);
	expect(second.length).toBeGreaterThan(0);
	expect(first.filter((file) => second.includes(file))).toEqual([]);
	const versions = [1, 2].map(
		(n) => shop.records.experiments.get(n)?.setup.versions,
	);
	expect(versions[0]).toHaveLength(2);
	expect(versions[1]).toHaveLength(2);
	expect(versions[0]).not.toEqual(versions[1]);
	// the page's list: both stand judged, each by its own number
	const shown = Overview.of(shop.records).experiments;
	expect(shown.map(({ stage }) => stage?.words)).toEqual([
		"v2 judged",
		"v1 judged",
	]);
	// asked which, each is said in its own numbering
	const both = await typed(shop, "show");
	expect(both.text).toMatch(/exp:2 v1 judged: .*\n {2}exp:1 v1 judged: /);
});

test("a command that names none: by its branch where one experiment tried it, else asked which, with the line for each", async () => {
	const { shop } = await twoOpen();
	const work = shop.worktree("one", "your order comes Tuesday, thank you");
	const asked = await typed(shop, "try", work);
	expect(asked.exit).toBe(EXIT.refused);
	expect(asked.text).toContain("2 experiments are open: say which with --exp");
	expect(
		asked.next.map((line) => line.split(" ").slice(0, 4).join(" ")),
	).toEqual(["gbench try --exp 2", "gbench try --exp 1"]);
	await typed(shop, "try", work, { exp: "2", only: "r1" });
	await Promise.all([
		typed(shop, "try", work, { exp: "2", cases: "2" }),
		judging(shop, 2),
	]);
	shop.commit(work, "it comes Tuesday, thank you so much");
	const [next] = await Promise.all([
		typed(shop, "try", work, { cases: "2" }),
		judging(shop, 2),
	]);
	expect(next.exit).toBe(EXIT.done);
	expect(shop.records.experiments.get(2)?.setup.versions).toHaveLength(3);
	expect(shop.records.experiments.get(1)?.setup.versions).toHaveLength(1);
	// its lines name it, and run as printed
	expect(next.next.join("\n")).toContain("--exp 2");
	const shown = await typed(shop, "show", "exp:2/v2");
	expect(shown.exit).toBe(EXIT.done);
	const both = await typed(shop, "show");
	expect(both.exit).toBe(EXIT.done);
	expect(both.text).toContain("exp:1 ");
	expect(both.text).toContain("exp:2 ");
});

test("finish ends its own alone; with one left, no command names it any more", async () => {
	const { shop } = await twoOpen();
	expect((await typed(shop, "finish")).exit).toBe(EXIT.refused);
	const ended = await typed(shop, "finish", "exp:1");
	expect(ended.exit).toBe(EXIT.done);
	expect(statesOf(shop)).toEqual(["2 running", "1 ended"]);
	const stands = await typed(shop, "show");
	expect(stands.text).toContain("exp:2 ");
	expect(stands.next.join("\n")).not.toContain("--exp");
	const past = await typed(shop, "try", "v1", { exp: "7" });
	expect(past.text).toContain("no exp:7");
});

test("each is measured from its own original, and its versions run in folders of its own", async () => {
	const shop = shopWith();
	await typed(shop, "start", shop.path);
	const before = shop.records.versions.get("original");
	shop.commit(shop.folder, "thank you, it comes Friday");
	const second = join(shop.folder, "second.yaml");
	writeFileSync(second, readFileSync(shop.path, "utf8"));
	await typed(shop, "start", second, { beside: true });
	const [one, two] = [1, 2].map((n) =>
		Records.forExperiment(shop.records, shop.records.experiments.get(n)),
	);
	expect(one?.versions.get("original")).toEqual(before as never);
	const own = two?.versions.get("original");
	expect(own?.commit).toBe(shop.records.experiments.get(2)?.setup.original);
	expect(own?.commit).not.toBe(before?.commit);
	expect(own?.worktree).not.toBe(before?.worktree);
	// a server of the second is the second's alone, and every place's are found by whoever ends them all
	two?.versions.serving("original", { port: 1, pid: 2, copied: [] });
	expect(one?.versions.get("original")?.pid).toBeUndefined();
	expect(
		Records.inEveryPlace(shop.records).flatMap((its) =>
			its.versions.list().flatMap(({ pid }) => pid ?? []),
		),
	).toEqual([2]);
});
