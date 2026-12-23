// SH3-1: an earlier experiment's next lines carry its prefix where a bare version would be read in another experiment's
// own numbering (T16: a bare `v1` is the running experiment's first version), so each runs, through `show` as routed,
// to the experiment it came from.
import { expect, setDefaultTimeout, test } from "bun:test";
import { showAnyVerb } from "../instance/verb-forms";
import { FILE, shopWith } from "./shop.fixture";

setDefaultTimeout(120_000);

const FIRST = "Monday it comes, thank you";

test("exp:1 ended, exp:2 running with its own v1 (another commit) and judge files waiting: exp:1's next lines say exp:1/…, each runs to exp:1", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.start();
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree, { cases: "8" }));
	await shop.judged(shop.confirm(worktree, "8"));
	await shop.finish();
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	// another experiment, running, its file beside the first, its own v1 another commit, its judge files left waiting
	shop.record(24);
	shop.write(FILE.replace("recording:1", "recording:2"));
	await shop.start();
	expect(shop.records.experiments.running()?.n).toBe(2);
	await shop.tryIt(shop.worktree("b", "it comes Monday"));
	const show = async (address: string) =>
		showAnyVerb(shop.context, {
			verb: "show",
			args: [address],
			flags: {},
			folder: shop.folder,
		});
	// a bare v1 is the running experiment's own
	expect((await show("v1")).text).not.toContain(FIRST);
	const stands = await show("exp:1");
	const versionLine = stands.next.find((line) => /show \S*v\d/.test(line));
	expect(versionLine).toBe("gbench show exp:1/v1");
	const ofVersion = await show("exp:1/v1");
	expect(ofVersion.exit).toBe(0);
	expect(ofVersion.text).toContain(FIRST);
	expect(ofVersion.next[0]).toMatch(/^gbench show exp:1\/v1\/r\d+$/);
	const ofCase = await show(
		ofVersion.next[0]?.slice("gbench show ".length) ?? "",
	);
	expect(ofCase.exit).toBe(0);
	expect(ofCase.text).toContain(FIRST);
});
