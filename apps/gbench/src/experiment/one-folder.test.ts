// An agent works in one folder: each of its commits is a version, the next one committed while the one before is measured;
// the bench needs the commit alone, so a version is finished with after its folder and its branch are gone.

import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { git } from "../lib/git-fixture";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { Overview } from "./reading/overview";
import { FILE, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { startVerb } from "./start-verb";
import { tryVerbOf } from "./try-verb";
import { nextVersionOn, workFolderOf } from "./work-folder";

setDefaultTimeout(30_000);

const FIRST = "Monday it comes, thank you";

test("the same line after another commit, while the first is measured: each is a version of its own, measured as committed", async () => {
	const shop = shopWith();
	await shop.start();
	const folder = shop.worktree("work", FIRST);
	const first = shop.tryIt(folder);
	await Bun.sleep(5);
	shop.commit(folder, "late");
	const [left, other] = await Promise.all([
		first,
		shop.judged(shop.tryIt(folder)),
	]);
	// its folder holds another commit by now: its own name picks it up
	expect(left.exit).toBe(0);
	expect(left.next).toEqual(["gbench try v1 --cases 6"]);
	const one = await shop.judged(shop.tryIt("v1"));
	expect(one.text).toStartWith(`exp:1 · v1 · it says: ${FIRST}`);
	expect(other.text).toStartWith("exp:1 · v2 · it says: late");
	const outputs = (version: string) => [
		...new Set(
			shop.sent
				.filter((id) => id.includes(`/${version}/`))
				.map((id) =>
					String(shop.records.samples.get(id)?.nodes[0]?.output).replace(
						/ \(\d\)$/,
						"",
					),
				),
		),
	];
	expect(outputs("v1")).toEqual([FIRST]);
	expect(outputs("v2")).toEqual(["late"]);
	// what stopped v1 names it: the folder holds another by then
	shop.ways.wait = { pollMs: 5, takenMs: 40, answerMs: 4_000 };
	const alone = await shop.tryIt(folder, { replays: "4" });
	expect(alone.exit).toBe(4);
	expect(alone.next[0]).toBe("gbench try v2 --replays 4");
});

test("its folder and its branch gone, an earlier version is replayed again and finished with", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const folder = shop.worktree("work", FIRST);
	await shop.judged(shop.tryIt(folder));
	shop.commit(folder, "late");
	await shop.judged(shop.tryIt(folder));
	git(shop.folder, "worktree", "remove", "--force", folder);
	git(shop.folder, "branch", "-D", "work");
	git(shop.folder, "reflog", "expire", "--expire=now", "--all");
	git(shop.folder, "gc", "-q", "--prune=now");
	const answer = await shop.judged(shop.confirm("v1", "8"));
	expect(answer.text).toContain("confirmed on 8 cases no version had run on");
});

test("building on an older version is a branch in the same folder; a folder already there is tried", async () => {
	const shop = shopWith();
	await shop.start();
	const { line } = nextVersionOn(shop.context, "original");
	// the line as it is given
	git(shop.folder, ...line.split(" ").slice(1));
	const folder = resolve(shop.folder, "..", "shop-shop-work");
	shop.commit(folder, FIRST);
	const first = await shop.judged(shop.tryIt(folder));
	expect(first.next).toEqual([
		"gbench try v1 --cases all",
		"gbench try ../shop-shop-work",
	]);
	git(folder, "checkout", "-q", "--detach", "main");
	const { next, text, address } = showExperiment(shop.context, {
		verb: "show",
		args: ["v1"],
		flags: {},
		folder: shop.folder,
	});
	// V1-59: the version's own address; V6-5: in its experiment, so it reads back to it
	expect(address).toBe(`gbench://${shop.records.project.name}/exp:1/v1`);
	const held = shop.records.versions.get("v1")?.commit.slice(0, 7);
	expect(next).toEqual([
		// tried on six of the twelve there: the rest first (runs-cases-waves#D28)
		"gbench try v1 --cases all",
		`git -C ../shop-shop-work switch -c shop-shop-work-2 ${held}`,
	]);
	// SH-2, runs-cases-waves#D8: only the budget is the person's
	expect(text).not.toContain("asks the person");
});

test("the folder start proposed, made and not tried yet, is the one to go on in: never a second one", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt("original", { cases: "all" }));
	const { line } = nextVersionOn(shop.context, "original");
	const shown = () =>
		showExperiment(shop.context, {
			verb: "show",
			args: [],
			flags: {},
			folder: shop.folder,
		}).next;
	expect(shown()).toEqual([line]);
	git(shop.folder, ...line.split(" ").slice(1));
	// nothing new in it yet
	expect(shown()).toEqual(["gbench try ../shop-shop-work"]);
	await shop.start();
	expect(shown()).toEqual(["gbench try ../shop-shop-work"]);
	shop.commit(resolve(shop.folder, "..", "shop-shop-work"), FIRST);
	expect(shown()).toEqual(["gbench try ../shop-shop-work"]);
});

test("a folder proposed to one checkout, not made yet, is not proposed to another", async () => {
	const shop = shopWith();
	const there = shop.worktree("theirs", FIRST);
	await shop.start();
	const theirs = { ...shop.context, folder: there };
	expect(workFolderOf(theirs)).toEndWith("shop-shop-work-2");
	expect(workFolderOf(shop.context)).toEndWith("shop-shop-work");
});

test("a folder at the proposed path that is no checkout is not worked in", async () => {
	const shop = shopWith();
	await shop.start();
	mkdirSync(resolve(shop.folder, "..", "shop-shop-work"));
	expect(workFolderOf(shop.context)).toEndWith("shop-shop-work-2");
});

test("the folder offered is one this checkout tried from: never another checkout's, nor one a person works in", async () => {
	const shop = shopWith();
	// another checkout's agent made this one, before any was proposed here
	const theirs = shop.worktree("shop-shop-work", "their words");
	await shop.start();
	const makesOne =
		/^git worktree add \.\.\/shop-shop-work-2 -b shop-shop-work-2 [0-9a-f]{7}$/;
	expect(nextVersionOn(shop.context, "original").line).toMatch(makesOne);
	// tried from the person's own folder: a version, and not where the next is written
	shop.commit(shop.folder, FIRST);
	const tried = await shop.judged(shop.tryIt(shop.folder));
	expect(tried.next[1]).toMatch(makesOne);
	// the other one's newest version is not where this one goes on
	const own = shop.worktree("mine", "Monday, thank you");
	expect((await shop.judged(shop.tryIt(own))).next[1]).toContain("../mine");
	const other = {
		...shop,
		context: { ...shop.context, folder: theirs },
	};
	expect(nextVersionOn(other.context, "original").line).not.toContain("mine");
});

test("a work folder of the agent's own naming, tried from inside it, is the one to go on in: no other is advised", async () => {
	const shop = shopWith();
	await shop.start();
	const own = shop.worktree("my-naming", FIRST);
	const inside = { ...shop, context: { ...shop.context, folder: own } };
	await shop.judged(
		tryVerbOf(shop.ways)(inside.context, {
			verb: "try",
			args: [own],
			flags: {},
			folder: own,
		}),
	);
	expect(workFolderOf(inside.context)).toBe(own);
	expect(nextVersionOn(inside.context, "v1")).toEqual({
		line: "gbench try .",
		how: "the next version: change ., commit, then gbench try .",
	});
});

test("an experiment another checkout runs ends at a start here, said", async () => {
	const shop = shopWith();
	const there = shop.worktree("theirs", FIRST);
	writeFileSync(join(there, "experiment.yaml"), FILE);
	const theirs = { ...shop.context, folder: there };
	const opened = await startVerb(theirs, {
		verb: "start",
		args: [join(there, "experiment.yaml")],
		flags: {},
		folder: there,
	});
	expect(opened.exit).toBe(0);
	const here = await shop.start();
	expect(here.text).toStartWith("exp:2 opened");
	// each is of the checkout its file is in: the page asks that one's app
	expect(
		Overview.of(shop.records).experiments.map(({ n, checkout }) => [
			n,
			checkout,
		]),
	).toEqual([
		[2, realpathSync.native(shop.folder)],
		[1, realpathSync.native(there)],
	]);
	expect(here.text).toContain("\n  exp:1 ends, its results kept\n");
	expect(shop.records.experiments.running()?.n).toBe(2);
});

test("T72: a project in a subfolder of its repository works beside the repository, never inside the person's tree", () => {
	const repo = join(mkdtempSync(join(tmpdir(), "gbench-beside-")), "MYSHOP");
	const folder = join(repo, "packages", "graph-server");
	mkdirSync(folder, { recursive: true });
	git(repo, "init", "-q");
	const context = {
		folder,
		records: {
			meta: { get: () => undefined },
			experiments: { running: () => undefined, list: () => [] },
		},
	} as unknown as VerbContext<Records>;
	expect(workFolderOf(context, "soft_skills")).toBe(
		join(dirname(repo), "MYSHOP-soft_skills-work"),
	);
});

test("T122: show <version>/<a case not there> says the case meant, its line the next", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday")));
	const [name = ""] = shop.cases();
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: [`v1/${name}x`],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.exit).toBe(2);
	expect(shown.text).toContain(`did you mean ${name}?`);
	expect(shown.next).toEqual([`gbench show v1/${name}`]);
});

test("m9: a case typed with another prefix is still the one meant: its last part names it", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(shop.tryIt(shop.worktree("a", "Monday")));
	const [name = ""] = shop.cases();
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: [`v1/intake-${name}`],
		flags: {},
		folder: shop.folder,
	});
	expect(shown.text).toContain(`did you mean ${name}?`);
	expect(shown.next).toEqual([`gbench show v1/${name}`]);
});
