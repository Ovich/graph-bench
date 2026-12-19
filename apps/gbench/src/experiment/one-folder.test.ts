// An agent works in one folder: each of its commits is a version, the next one committed while the one before is measured;
// the bench needs the commit alone, so a version is finished with after its folder and its branch are gone.
import { expect, setDefaultTimeout, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

setDefaultTimeout(30_000);

const FIRST = "Monday it comes, thank you";

const git = (folder: string, ...words: string[]) => {
	const ran = spawnSync("git", ["-C", folder, ...words], {
		encoding: "utf8",
		windowsHide: true,
	});
	if (ran.status !== 0) throw new Error(ran.stderr);
	return ran.stdout.trim();
};

test("the same line after another commit, while the first is measured: each is a version of its own, measured as committed", async () => {
	const shop = shopWith();
	await shop.judged(shop.start());
	const folder = shop.worktree("work", FIRST);
	const first = shop.tryIt(folder);
	shop.commit(folder, "late");
	const [one, other] = await Promise.all([
		first,
		shop.tryIt(folder),
		shop.judging(),
	]);
	expect(one.text).toStartWith(`v2 · it says: ${FIRST}`);
	expect(other.text).toStartWith("v3 · it says: late");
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
	expect(outputs("v2")).toEqual([FIRST]);
	expect(outputs("v3")).toEqual(["late"]);
	// what stopped v2 names it: the folder holds another by then
	shop.ways.wait = { pollMs: 5, takenMs: 40, answerMs: 4_000 };
	const alone = await shop.tryIt(folder, { replays: "4" });
	expect(alone.exit).toBe(3);
	expect(alone.next).toEqual(["gbench try v3 --replays 4"]);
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
	const answer = await shop.judged(shop.finish("v2"));
	expect(answer.text).toContain("confirmed on the 8 conversations held back");
});

test("building on an older version is a branch in the same folder; a folder already there is tried", async () => {
	const shop = shopWith();
	const started = await shop.judged(shop.start());
	const [line = ""] = started.next;
	// the line as it is given
	git(shop.folder, ...line.split(" ").slice(1));
	const folder = resolve(shop.folder, "..", "shop-work");
	shop.commit(folder, FIRST);
	const first = await shop.judged(shop.tryIt(folder));
	expect(first.next).toEqual(["gbench try ../shop-work"]);
	git(folder, "checkout", "-q", "--detach", "main");
	const { next } = showExperiment(shop.context, {
		verb: "show",
		args: ["v2"],
		flags: {},
		folder: shop.folder,
	});
	const held = shop.records.versions.get("v2")?.commit.slice(0, 7);
	expect(next).toEqual([`git -C ../shop-work checkout -b shop-work-2 ${held}`]);
});
