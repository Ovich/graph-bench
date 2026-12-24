// An experiment that ended stays ended: `start` on its file opens a new one from today's commit, or from the file's
// `original:` (runs-cases-waves#D1); one that runs keeps the commit it was opened from.
import { expect, setDefaultTimeout, test } from "bun:test";
import { git } from "../lib/git-fixture";
import { Overview } from "./overview";
import { FILE, shopWith } from "./shop.fixture";

// git runs several times a version
setDefaultTimeout(60_000);

const headOf = (folder: string) => git(folder, "rev-parse", "HEAD").slice(0, 7);

test("after finish, start opens a new one from today's commit; typed again on one that runs, it goes on from its own", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	await shop.finish();
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	// V5-m4: its setup row says it is a new experiment from exp:1's file, never exp:1 itself
	shop.write(FILE.replace("words 2-12", "wordz"));
	expect((await shop.start()).exit).toBe(2);
	expect(Overview.of(shop.records).setups?.[0]?.after).toBe(1);
	shop.write(FILE);
	// nothing committed since: the same commit, another experiment all the same
	const same = await shop.start();
	expect(same.text).toStartWith("exp:2 opened · measured from ");
	expect(same.text).not.toContain("not committed");
	await shop.finish();

	shop.commit(shop.folder, "it comes Monday");
	const head = headOf(shop.folder);
	const started = await shop.start();
	expect(started.exit).toBe(0);
	expect(started.text).toStartWith(
		`exp:3 opened · measured from ${head}, today's commit`,
	);
	expect(shop.records.experiments.get(3)?.setup.original).toStartWith(head);
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	shop.commit(shop.folder, "it comes Tuesday");
	expect((await shop.start()).text).toStartWith(
		`exp:3 goes on · measured from ${head}, 1 commit ago · 24 conversations`,
	);
	expect(shop.records.experiments.running()?.n).toBe(3);
});
