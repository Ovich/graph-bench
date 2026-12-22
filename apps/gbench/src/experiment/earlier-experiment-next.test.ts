// SH3-1: an earlier experiment's next lines carry its prefix where the bare version would resolve to another one.
import { expect, setDefaultTimeout, test } from "bun:test";
import { FILE, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

setDefaultTimeout(120_000);

const FIRST = "Monday it comes, thank you";

test("exp:1 ended and another running with its own v1: exp:1's next lines say exp:1/v1, and each runs to exp:1", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	await shop.judged(shop.finish(worktree));
	expect(shop.records.experiments.get(1)?.state).toBe("ended");
	// another experiment, running, on cases of another recording, the same v1 tried in it too
	shop.record(24);
	shop.write(FILE.replace("recording:1", "recording:2"));
	await shop.judged(shop.start());
	const running = shop.records.experiments.running();
	expect(running?.n).toBe(2);
	await shop.judged(shop.tryIt(worktree));
	expect(shop.records.experiments.running()?.setup.versions).toContain("v1");
	const show = (address: string) =>
		showExperiment(shop.context, {
			verb: "show",
			args: [address],
			flags: {},
			folder: shop.folder,
		});
	const stands = show("exp:1");
	const versionLine = stands.next.find((line) => /show \S*v\d/.test(line));
	expect(versionLine).toMatch(/^gbench show exp:1\/v\d+$/);
	const address = (versionLine ?? "").slice("gbench show ".length);
	const ofVersion = show(address);
	expect(ofVersion.exit).toBe(0);
	expect(ofVersion.next[0]).toMatch(/^gbench show exp:1\/v\d+\/r\d+$/);
	const ofCase = show(ofVersion.next[0]?.slice("gbench show ".length) ?? "");
	expect(ofCase.exit).toBe(0);
});
