// V5-2: a version address its experiment doesn't hold (`exp:2/v1`, `exp:1/v7`) is answered as such, exit 2, its versions
// named and a next line that runs; never an empty version, never read as a graph.
import { expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { showAnyVerb } from "../instance/verb-forms";
import { FILE, shopWith } from "./shop.fixture";

setDefaultTimeout(120_000);

test("V5-2: exp:<n>/<version> it never tried is refused with its versions, exit 2, never an empty panel nor a graph", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const other = join(shop.folder, "other.yaml");
	writeFileSync(other, FILE);
	await shop.judged(shop.start({}, other));
	const show = (address: string) =>
		showAnyVerb(shop.context, {
			verb: "show",
			args: [address],
			flags: {},
			folder: shop.folder,
		});

	const none = await show("exp:2/v1");
	expect(none.exit).toBe(2);
	expect(none.text).toStartWith("exp:2 has no v1: its versions: original");
	expect(none.next.length).toBeGreaterThan(0);
	for (const line of none.next) expect(line).toStartWith("gbench ");

	const past = await show("exp:1/v7");
	expect(past.exit).toBe(2);
	expect(past.text).toStartWith("exp:1 has no v7: its versions: original, v1");
	expect(past.next).toContain("gbench show exp:1/v1");
	expect(past.next.join("\n")).not.toContain("agent");

	// a version it holds still reads
	expect((await show("exp:1/v1")).exit).toBe(0);
	expect((await show("exp:1/v1/r99")).exit).toBe(2);
});
