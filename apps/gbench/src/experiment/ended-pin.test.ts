// T141: a pin belongs to its experiment. Once finish ended it, a new start of the same file is measured from the file's
// `original:`, else HEAD, and the dry run says so; with nothing committed since, SH3-11 holds: the dry run says start refuses.
import { expect, setDefaultTimeout, spyOn, test } from "bun:test";
import { git } from "../lib/git-fixture";
import { Overview } from "./overview";
import { shopWith } from "./shop.fixture";

// git runs several times a version
setDefaultTimeout(60_000);

const headOf = (folder: string) => git(folder, "rev-parse", "HEAD").slice(0, 7);

test("start, finish for free, a commit: the dry run names HEAD, not the ended pin; start measures a new experiment from it", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const pinned = headOf(shop.folder);
	await shop.finish();
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	shop.commit(shop.folder, "it comes Monday");
	const head = headOf(shop.folder);
	const checked = await shop.start({ "dry-run": true });
	expect(checked.text).not.toContain("pinned when it started");
	expect(checked.text).not.toContain(pinned);
	expect(checked.text).toContain(
		`exp:1 ended; the original is HEAD ${head} now (set original: to choose)`,
	);
	expect(checked.text).not.toContain("refused");
	// V5-m4: its setup row says it is a new experiment from exp:1's file, never exp:1 itself
	expect(Overview.of(shop.records).setups?.[0]?.after).toBe(1);
	const started = await shop.judged(shop.start());
	expect(started.exit).toBe(0);
	expect(started.text).toContain("exp:2 started");
	expect(shop.records.experiments.get(2)?.setup.original).toStartWith(head);
	// a running experiment keeps its pin: nothing ended, its dry run says pinned
	shop.commit(shop.folder, "it comes Tuesday");
	expect((await shop.start({ "dry-run": true })).text).toContain(
		`pinned when it started · ${head}`,
	);
});

test("finish ended it and nothing committed since: the dry run says start refuses, in start's words", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	await shop.finish();
	const checked = await shop.start({ "dry-run": true });
	expect(checked.text).toContain(
		"started now it is refused: exp:1 ended: finished; its file starts it no more",
	);
	expect(checked.next[0]).toBe("gbench show");
	// the one ended experiment read, never the page's whole overview
	const wholeOverview = spyOn(Overview, "of");
	const again = await shop.start();
	expect(wholeOverview).not.toHaveBeenCalled();
	wholeOverview.mockRestore();
	expect(again.exit).toBe(2);
	expect(again.text).toStartWith(
		"exp:1 ended: finished; its file starts it no more",
	);
});
