// SH3-12: a replay read through its experiment, `show exp:<n>/v1/<case>`, is headed by the full address typed.
import { expect, setDefaultTimeout, test } from "bun:test";
import { showAnyVerb } from "../instance/verb-forms";
import { shopWith } from "./shop.fixture";

setDefaultTimeout(120_000);

test("SH3-12: show exp:1/v1/<case> heads its answer exp:1/v1/<case>, as typed", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const show = (address: string) =>
		showAnyVerb(shop.context, {
			verb: "show",
			args: [address],
			flags: {},
			folder: shop.folder,
		});
	const [name] = shop.cases();
	expect(name).toBeDefined();
	const ofCase = await show(`exp:1/v1/${name}`);
	expect(ofCase.exit).toBe(0);
	expect(ofCase.text.split("\n")[0]).toStartWith(`exp:1/v1/${name} · replay`);
});
