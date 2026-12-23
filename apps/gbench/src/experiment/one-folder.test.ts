// An agent works in one folder: each of its commits is a version, the next one committed while the one before is measured;
// the bench needs the commit alone, so a version is finished with after its folder and its branch are gone.

import { expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { git } from "../lib/git-fixture";
import type { VerbContext } from "../lib/verb-handler";
import type { Records } from "../records";
import { FILE, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { startVerbOf } from "./start-verb";
import { nextVersionOn, workFolderOf } from "./work-folder";

setDefaultTimeout(30_000);

const FIRST = "Monday it comes, thank you";

test("the same line after another commit, while the first is measured: each is a version of its own, measured as committed", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const folder = shop.worktree("work", FIRST);
	const first = shop.tryIt(folder);
	shop.commit(folder, "late");
	const [one, other] = await Promise.all([
		first,
		// --full: every replay there, not stopped once better is out of reach
		shop.tryIt(folder, { full: true }),
		shop.judging(),
	]);
	expect(one.text).toStartWith(`v1 · it says: ${FIRST}`);
	expect(other.text).toStartWith("v2 · it says: late");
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
	await shop.judged(shop.start());
	const folder = shop.worktree("work", FIRST);
	await shop.judged(shop.tryIt(folder));
	shop.commit(folder, "late");
	await shop.judged(shop.tryIt(folder));
	git(shop.folder, "worktree", "remove", "--force", folder);
	git(shop.folder, "branch", "-D", "work");
	git(shop.folder, "reflog", "expire", "--expire=now", "--all");
	git(shop.folder, "gc", "-q", "--prune=now");
	const answer = await shop.judged(shop.finish("v1"));
	expect(answer.text).toContain("confirmed on the 8 conversations held back");
});

test("building on an older version is a branch in the same folder; a folder already there is tried", async () => {
	const shop = shopWith();
	const started = await shop.judged(shop.start());
	const [line = ""] = started.next;
	// the line as it is given
	git(shop.folder, ...line.split(" ").slice(1));
	const folder = resolve(shop.folder, "..", "shop-shop-work");
	shop.commit(folder, FIRST);
	const first = await shop.judged(shop.tryIt(folder));
	expect(first.next).toEqual(["gbench try ../shop-shop-work"]);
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
		`git -C ../shop-shop-work switch -c shop-shop-work-2 ${held}`,
	]);
	// not in the experiment's permissions, so said: the person is asked once
	expect(text).toContain(
		"(this asks the person once: it isn't in the experiment's permissions)",
	);
});

test("the folder offered is one this checkout tried from: never another checkout's, nor one a person works in", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	// another checkout's agent made this one
	const theirs = shop.worktree("shop-shop-work", "their words");
	const next = async () => {
		const answer = await shop.start();
		return answer.next[0];
	};
	const makesOne =
		/^git worktree add \.\.\/shop-shop-work-2 -b shop-shop-work-2 [0-9a-f]{7}$/;
	expect(await next()).toMatch(makesOne);
	// tried from the person's own folder: a version, and not where the next is written
	shop.commit(shop.folder, FIRST);
	const tried = await shop.judged(shop.tryIt(shop.folder));
	expect(tried.next[0]).toMatch(makesOne);
	// the other one's newest version is not where this one goes on
	const own = shop.worktree("mine", "Monday, thank you");
	expect((await shop.judged(shop.tryIt(own))).next[0]).toContain("../mine");
	const other = {
		...shop,
		context: { ...shop.context, folder: theirs },
	};
	expect(nextVersionOn(other.context, "original").line).not.toContain("mine");
});

test("an experiment another checkout runs is not ended by a start here: refused, naming it, its folder and when it last did something, until it is finished there", async () => {
	const shop = shopWith();
	const there = shop.worktree("theirs", FIRST);
	const path = join(there, "experiment.yaml");
	writeFileSync(path, FILE);
	const from = (folder: string, flags = {}) => ({
		verb: "start" as const,
		args: [join(folder, "experiment.yaml")],
		flags,
		folder,
	});
	const start = startVerbOf(shop.ways);
	const theirs = { ...shop.context, folder: there };
	expect((await shop.judged(start(theirs, from(there)))).exit).toBe(0);
	const refused = await shop.start();
	expect(refused.exit).toBe(2);
	expect(refused.text).toMatch(
		/^exp:1 runs from another checkout, .*theirs: "Customers learn when their order arrives"; it last did something at 2026-12-19 \d\d:\d\d\. One runs at a time, and starting here would end it$/,
	);
	expect(refused.next).toEqual([
		expect.stringMatching(
			/^once nobody works on it there, end it, free: gbench finish, run in .*theirs$/,
		),
	]);
	const checked = await shop.start({ "dry-run": true });
	expect(checked.text).toContain(
		"started now it is refused: exp:1 runs from another checkout",
	);
	expect(checked.next).toEqual(refused.next);
	expect(shop.records.experiments.running()?.n).toBe(1);
	// from there it goes on, and once it is finished this one starts
	expect((await shop.judged(start(theirs, from(there)))).exit).toBe(0);
	await shop.finish();
	expect((await shop.judged(shop.start())).text).toContain("exp:2 started");
	// a checkout that is gone holds nothing; exp:2 stopped by exp:1 started again there, its line in the activity (SH3-11)
	shop.records.experiments.state(2, "ended");
	shop.records.experiments.state(1, "running");
	shop.records.activity.add({
		kind: "verb",
		act: true,
		command: "gbench start",
		text: "",
	});
	git(shop.folder, "worktree", "remove", "--force", there);
	expect((await shop.judged(shop.start())).exit).toBe(0);
});

test("T72: a project in a subfolder of its repository works beside the repository, never inside the person's tree", () => {
	const repo = join(mkdtempSync(join(tmpdir(), "gbench-beside-")), "JOBAPP");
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
		join(dirname(repo), "JOBAPP-soft_skills-work"),
	);
});

test("T122: show <version>/<a case not there> says the case meant, its line the next", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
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
	await shop.judged(shop.start());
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
