// T141: a pin belongs to its experiment. Once finish ended it, a new start of the same file is measured from the file's
// `original:`, else HEAD, and start says so; with nothing committed since, the experiment goes on.
import { expect, setDefaultTimeout, test } from "bun:test";
import { git } from "../lib/git-fixture";
import { Overview } from "./overview";
import { FILE, shopWith } from "./shop.fixture";

// git runs several times a version
setDefaultTimeout(60_000);

const headOf = (folder: string) => git(folder, "rev-parse", "HEAD").slice(0, 7);

test("start, finish for free, a commit: start names HEAD, not the ended pin, and measures a new experiment from it", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const pinned = headOf(shop.folder);
	await shop.finish();
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	shop.commit(shop.folder, "it comes Monday");
	const head = headOf(shop.folder);
	// V5-m4: its setup row says it is a new experiment from exp:1's file, never exp:1 itself
	shop.write(FILE.replace("shop/write", "shop/nowhere"));
	expect((await shop.start()).exit).toBe(2);
	expect(Overview.of(shop.records).setups?.[0]?.after).toBe(1);
	shop.write(FILE);
	const started = await shop.start();
	expect(started.text).not.toContain("pinned when it started");
	expect(started.text).not.toContain(pinned);
	expect(started.text).toContain(
		`exp:1 ended; the original is HEAD ${head} now (set original: to choose)`,
	);
	expect(started.exit).toBe(0);
	expect(started.text).toContain("exp:2 started");
	expect(shop.records.experiments.get(2)?.setup.original).toStartWith(head);
	// a running experiment keeps its pin: nothing ended, start says pinned
	shop.commit(shop.folder, "it comes Tuesday");
	expect((await shop.start()).text).toContain(
		`pinned when it started · ${head}`,
	);
});

test("finish ended it and nothing committed since: the same experiment goes on", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	await shop.finish();
	expect((await shop.start()).text).toStartWith("exp:1 goes on");
	expect(shop.records.experiments.running()?.n).toBe(1);
});
