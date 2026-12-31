// rc2 re-walk (V7-1, V7-3, V7-5, V7-6, V6-5): a later experiment's versions are named on every line as it calls them, never
// by the project's kept names: `show original`'s next line, a version's address, a commit tried in full since, the hints
// in a reply's words; and `--against` reads a pair judged against each other the same either way round.
import { expect, setDefaultTimeout, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
	EXIT,
	type ExperimentsOverview,
	type VerbAnswer,
	type VerbRequest,
} from "@graph-bench/contracts";
import { experimentsOverviewResponse } from "../instance/experiments-route";
import { showAnyVerb } from "../instance/verb-forms";
import { git } from "../lib/git-fixture";
import { judgeVerbOf } from "./judge-verb";
import { Overview } from "./overview";
import { FILE, shopWith } from "./shop.fixture";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers, thrownInOwnNumbers } from "./version-numbers";
import { casesDrawn } from "./waves";

setDefaultTimeout(240_000);

const FIRST = "Monday it comes, thank you";

/** exp:1 ended with v1 and v2 (built on v1, judged against it); exp:2 running, its first try kept as the project's v3. */
async function twoExperiments() {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const firstWork = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(firstWork));
	await shop.judged(
		shop.tryIt(shop.worktree("a2", "it comes Monday, thanks", "a"), {
			against: "v1",
		}),
	);
	await shop.judged(shop.confirm(firstWork, "8"));
	await shop.finish();
	shop.record(24);
	shop.write(FILE);
	await shop.start();
	const show = (address: string, flags = {}) =>
		showAnyVerb(shop.context, {
			verb: "show",
			args: address ? [address] : [],
			flags,
			folder: shop.folder,
		});
	const tryIt = (
		folder: string,
		flags: Record<string, string> = { cases: "6" },
	) =>
		shop.judged(
			inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
				verb: "try",
				args: [resolve(shop.folder, folder)],
				typed: folder,
				flags,
				folder: shop.folder,
			} as VerbRequest),
		);
	return { shop, show, tryIt };
}

/** Under the head of two versions side by side, a line a question; then who read what, and the cases. */
const questionLinesOf = (text: string): string[] => {
	const [, ...lines] = text.split("\n");
	const end = lines.findIndex((line) =>
		/^ {2}(?:⚠|what judges read)/.test(line),
	);
	const its = end < 0 ? lines : lines.slice(0, end);
	expect(its.length).toBeGreaterThan(0);
	return its;
};

test("V7-1: in a later experiment, show original names its versions as it calls them, from its first read on", async () => {
	const { shop, show, tryIt } = await twoExperiments();
	// a fresh experiment's first read: no version of its own yet, none of exp:1's named
	const fresh = await show("original");
	expect(fresh.exit).toBe(0);
	expect(`${fresh.text}\n${fresh.next.join("\n")}`).not.toMatch(/\bv\d+\b/);
	await tryIt(shop.worktree("b", "it comes Monday"));
	expect(shop.records.experiments.running()?.setup.versions).toContain("v3");
	const original = await show("original");
	expect(original.next).toEqual(["gbench show v1"]);
	const ran = await show("v1");
	expect(ran.exit).toBe(0);
	expect(ran.text).toStartWith("exp:2 · v1 · it says: it comes Monday");
});

test("V6-5: a version's address names its experiment and reads back to that version", async () => {
	const { shop, show, tryIt } = await twoExperiments();
	await tryIt(shop.worktree("b", "it comes Monday"));
	const ofLater = await show("v1");
	expect(ofLater.address).toBe(
		`gbench://${shop.records.project.name}/exp:2/v1`,
	);
	const back = await show(ofLater.address);
	expect(back.exit).toBe(0);
	expect(back.text).toStartWith("exp:2 · v1 · it says: it comes Monday");
	const ofEarlier = await show("exp:1/v1");
	expect(ofEarlier.address).toBe(
		`gbench://${shop.records.project.name}/exp:1/v1`,
	);
	expect((await show(ofEarlier.address)).text).toStartWith(
		`exp:1 · v1 · it says: ${FIRST}`,
	);
});

test("V7-5: a commit looked at, then tried in full, opens by either address, its number or its commit", async () => {
	const { shop, show, tryIt } = await twoExperiments();
	const firstCase = "r25";
	const work = shop.worktree("b", "it comes Monday");
	const commit = git(work, "rev-parse", "--short=7", "HEAD");
	await tryIt(work, { only: firstCase });
	expect((await show(commit)).text).toStartWith(`${commit} · 1 replay kept`);
	await tryIt(work);
	for (const [address, numbered] of [
		[commit, "v1"],
		[`${commit}/${firstCase}`, `v1/${firstCase}`],
		[`exp:2/${commit}/${firstCase}`, `exp:2/v1/${firstCase}`],
	] as const) {
		const now = await show(address);
		expect(now.exit).toBe(0);
		expect(now).toEqual(await show(numbered));
	}
});

test("V7-3: --against reads two versions judged against each other the same either way round, counts included", async () => {
	const { show } = await twoExperiments();
	const forward = await show("exp:1/v2", { against: "v1" });
	const backward = await show("exp:1/v1", { against: "v2" });
	expect(forward.text).not.toContain("each judged against the original alone");
	expect(backward.text).not.toContain("each judged against the original alone");
	expect(backward.text).toStartWith("v1 against v2, v2 judged against v1");
	const counted = /better \d+ · \d+ replays/;
	for (const answer of [forward, backward])
		for (const line of questionLinesOf(answer.text))
			expect(line).toMatch(counted);
	// the one judged against the other has its cases under it
	expect(forward.text).toContain("\n  cases, a sign a replay: ");
});

test("V7-6: the hints in exp:1/original's words keep exp:1/", async () => {
	const { show } = await twoExperiments();
	const earlier = await show("exp:1/original");
	expect(earlier.text).toMatch(
		/one is read with gbench show exp:1\/original\/r\d+/,
	);
	expect(earlier.text).not.toMatch(/gbench show original\//);
});

test("V7-6: a sample another experiment made reads as it does there, after that experiment's name", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	await shop.judged(shop.finish());
	// a second file on the same conversations: its original's replays are exp:1's, kept
	const second = join(shop.folder, "second.yaml");
	writeFileSync(second, readFileSync(shop.path, "utf8"));
	await shop.start({}, second);
	await shop.judged(shop.tryIt(shop.worktree("b", "it comes Monday")));
	expect(shop.records.experiments.running()?.n).toBe(2);
	const show = (address: string) =>
		showAnyVerb(shop.context, {
			verb: "show",
			args: [address],
			flags: {},
			folder: shop.folder,
		});
	const drawnIn = (n: number) => {
		const record = shop.records.experiments.get(n);
		return record ? casesDrawn(record.setup) : [];
	};
	const shared = drawnIn(2).find((name) => drawnIn(1).includes(name));
	expect(shared).toBeDefined();
	const there = await show(`exp:1/original/${shared}`);
	const here = await show(`original/${shared}`);
	const [, where, when] = /· replayed in try (\S+ \S+)/.exec(there.text) ?? [];
	expect(where ?? when).toBeDefined();
	expect(here.text).toContain(`· from exp:1 try ${where}`);
});

test("V8-2, V8-4: --against reads a version typed with its experiment as it reads the bare one, its verdicts and counts in --json too", async () => {
	const { show } = await twoExperiments();
	const bare = await show("exp:1/v2", { against: "v1" });
	const qualified = await show("exp:1/v2", { against: "exp:1/v1" });
	expect(qualified.exit).toBe(0);
	expect(qualified.text).toBe(bare.text);
	expect(qualified.data).toEqual(bare.data);
	expect(bare.text).not.toContain("not asked");
	const data = bare.data as {
		judged: boolean;
		questions: {
			question: string;
			says: string;
			up: number;
			down: number;
			of: number;
		}[];
	};
	expect(data.judged).toBe(true);
	expect(data.questions).toHaveLength(questionLinesOf(bare.text).length);
	for (const each of data.questions) {
		expect(
			["judge", "check"]
				.map((by) => `  ${each.question} (${by}): ${each.says}`)
				.filter((line) => bare.text.includes(line)),
		).toHaveLength(1);
		expect(each.up + each.down).toBeLessThanOrEqual(each.of);
	}
	// another experiment's version is no side of this one's: refused, never read as this one's
	const elsewhere = await show("exp:1/v2", { against: "exp:2/original" });
	expect(elsewhere.exit).toBe(2);
});

test("V8-3: every address show prints of the experiments and their comparisons reads back, the page's replay form too", async () => {
	const { shop, show, tryIt } = await twoExperiments();
	await tryIt(shop.worktree("b", "it comes Monday"));
	const { records } = shop;
	const firsts = [
		...records.experiments.list().map(({ n }) => `exp:${n}`),
		...records.experiments
			.list()
			.flatMap(({ n }) =>
				records.comparisons
					.of(n)
					.flatMap((comparison) => [
						`compare:${comparison.n}`,
						...comparison.setup.pairs.map(
							(pair) => `compare:${comparison.n}/${pair.id}`,
						),
					]),
			),
	];
	const ADDRESS = /\bexp:\d+\/[^\s'"`,;·)\]]+/g;
	const printed = new Set<string>();
	for (const first of firsts) {
		const answer = await show(first);
		expect(answer.exit).toBe(0);
		const said = `${answer.text}\n${answer.next.join("\n")}\n${JSON.stringify(answer.data)}`;
		for (const [address] of said.matchAll(ADDRESS)) printed.add(address);
	}
	// a pair names its two replays by the address show reads them by
	const pair = await show(
		firsts.find((each) => /^compare:\d+\/p/.test(each)) ?? "",
	);
	expect(pair.text).toMatch(/exp:\d+\/(original|v\d+)\/[^/\s]+\/\d+/);
	expect(printed.size).toBeGreaterThan(0);
	const unread = [];
	for (const address of printed)
		if ((await show(address)).exit !== 0) unread.push(address);
	expect(unread).toEqual([]);
	// the page's foot names a replay by its kept id: it reads as the address the pair prints
	const [comparison] = records.comparisons.of(1);
	const [first] = comparison?.setup.pairs ?? [];
	const [, address] =
		/· original (\S+)/.exec(
			(await show(`compare:${comparison?.n}/${first?.id}`)).text,
		) ?? [];
	const byId = await show(first?.a ?? "");
	expect(byId.exit).toBe(0);
	expect(byId.text).toBe((await show(address ?? "")).text);
});

test("V1-1: a version that stops a line is named the same by try, show, the page and the judging panel's answer, whatever the project keeps it as", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	await shop.judged(shop.finish());
	shop.write(FILE.replace("the order arrives?", "it comes?"));
	await shop.start();
	const tryIt = (folder: string) =>
		inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
			verb: "try",
			args: [folder],
			typed: folder,
			flags: { cases: "6" },
			folder: shop.folder,
		} as VerbRequest);
	await shop.judged(tryIt(shop.worktree("b", "it comes Monday")));
	// kept as the project's v3, its own v2; v2 is what the project keeps its own v1 as
	expect(shop.records.experiments.running()?.setup.versions).toEqual([
		"original",
		"v2",
	]);
	const failed = await tryIt(shop.worktree("c", null));
	const [cause = ""] = failed.text.split("\n");
	expect(cause).toMatch(
		/^v2 stopped, 3 replays in a row failed: exp:2\/r\d+\/v2\/1: /,
	);
	const shown = await showAnyVerb(shop.context, {
		verb: "show",
		args: [],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.text).toContain(`stopped: ${cause}`);
	const page = (await experimentsOverviewResponse(
		shop.records,
	).json()) as ExperimentsOverview;
	const [experiment] = page.experiments;
	expect(experiment?.stage?.halt?.cause).toBe(cause);
	expect(experiment?.stage?.halt?.next).toBe(failed.next[0]);
	expect(
		experiment?.versions.map(({ name, stage }) => [name, stage?.halt?.cause]),
	).toEqual([
		["original", undefined],
		["v1", undefined],
		["v2", cause],
	]);
	expect(Overview.briefLines(shop.records).join("\n")).toContain(cause);
	const judge = await inOwnNumbers(
		judgeVerbOf({ answerMs: 300, startMs: 100, pollMs: 5 }),
	)(shop.context, {
		verb: "judge",
		args: [],
		flags: {},
		folder: shop.folder,
	});
	expect(judge.text).toContain(cause);
});

test("V1-1: questions changed, and an error no verb expects, name a later experiment's versions as it does; the line again goes on", async () => {
	const { shop, tryIt } = await twoExperiments();
	await tryIt(shop.worktree("b", "it comes Monday"));
	// the project's v3, its own v1
	expect(shop.records.experiments.running()?.setup.versions).toEqual([
		"original",
		"v3",
	]);
	shop.context.notes = [];
	shop.write(
		readFileSync(shop.path, "utf8").replace("the order arrives?", "it comes?"),
	);
	await tryIt(shop.worktree("c", "late"));
	expect(shop.context.notes.join("\n")).toContain(
		"until then v1 keeps what it came to, by the earlier rubric",
	);
	const request: VerbRequest = {
		verb: "try",
		args: ["v2"],
		flags: {},
		folder: shop.folder,
	};
	const answer = thrownInOwnNumbers(shop.records, request, {
		address: "",
		exit: EXIT.failed,
		text: "try failed: v4's worktree is gone",
		next: ["gbench try v2"],
		data: { failed: "v4's worktree is gone" },
	} as VerbAnswer);
	expect(answer).toMatchObject({
		text: "try failed: v2's worktree is gone",
		next: ["gbench try v2"],
		data: { failed: "v2's worktree is gone" },
	});
	const page = (await experimentsOverviewResponse(
		shop.records,
	).json()) as ExperimentsOverview;
	expect(page.experiments[0]?.stage?.halt).toMatchObject({
		cause: "try failed: v2's worktree is gone",
		next: "gbench try v2",
	});
});
