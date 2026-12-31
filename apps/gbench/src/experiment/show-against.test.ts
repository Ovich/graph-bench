// F45: a case read against the version named, not only against what its version is judged against now: an answer once given
// is readable whatever line runs meanwhile. F46: what a look printed is read again with one line, nothing sent.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import type { VerbRequest } from "@graph-bench/contracts";
import { type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

// git runs several times a version
setDefaultTimeout(60_000);

const open: Shop[] = [];
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const show = (shop: Shop, address: string, flags = {}) =>
	showExperiment(shop.context, {
		verb: "show",
		args: [address],
		flags,
		folder: shop.folder,
	} as VerbRequest);

/** v1 says when, v2 no more: both judged against the original. */
async function twoJudged(): Promise<Shop> {
	const shop = shopWith();
	open.push(shop);
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	await shop.judged(shop.tryIt(shop.worktree("b", "thank you")));
	return shop;
}

test("v2 judged against the original, then a line against v1 still open: both answers are read, each saying whom it is against", async () => {
	const shop = await twoJudged();
	const [name = ""] = shop.cases();
	const address = `v2/${name}/2`;
	const before = show(shop, address);
	expect(before.text).toContain("\n  v2 against original\n");
	expect(before.text).toContain("\n  says when: ");

	// no answer of that comparison yet: the two are read all the same, and it is said
	const none = show(shop, address, { against: "v1" });
	expect(none.exit).toBe(0);
	expect(none.text).toContain("\n  no judge has answered v2 against v1\n");
	expect(none.text).not.toContain("says when:");

	const line = shop.tryIt("v2", { against: "v1" });
	while (!shop.records.comparisons.of(1).some(({ setup }) => setup.a === "v1"))
		await Bun.sleep(5);
	// its judges still to answer
	expect(show(shop, address, { against: "v1" }).text).not.toContain(
		"says when:",
	);
	const meanwhile = show(shop, address, { against: "original" });
	// read against another than its own now: each line it gives says so
	const plainly = (text: string) => text.replaceAll(" --against original", "");
	expect(plainly(meanwhile.text)).toBe(before.text);

	await shop.judged(line);
	expect(plainly(show(shop, address, { against: "original" }).text)).toBe(
		before.text,
	);
	const against = show(shop, address, { against: "v1" });
	expect(against.exit).toBe(0);
	expect(against.text).toContain("\n  v2 against v1\n");
	expect(against.text).toContain("\n  says when: v1");
	// the whole version too, its cases and why it lost, as beside its own reference
	const whole = show(shop, "v2", { against: "v1" }).text;
	expect(whole).toStartWith("v2 against v1\n");
	expect(whole).toContain("\n  cases, a sign a replay: 1 says when");
	expect(whole).toMatch(
		/\n {2}why lost\n {4}1 says when\n {6}\S+ +v1 won \([AB]\): "/,
	);
	expect(show(shop, "v2", { against: "v1", lost: true }).text).toContain(
		"v2 · against v1\n  why lost\n",
	);
	// with no word of whom, the version's reference, as before
	expect(show(shop, address).text).toBe(against.text);
	// its calls beside the version named
	expect(
		show(shop, address, { calls: true, against: "original" }).text,
	).toContain(`${address} · against original/${name}/`);
	expect(
		plainly(show(shop, `exp:1/${address}`, { against: "exp:1/original" }).text),
	).toBe(`exp:1/${before.text}`);
	// never read as another comparison
	expect(show(shop, "v2", { no: true, against: "original" }).exit).toBe(2);
	expect(show(shop, `original/${name}`, { against: "v1" }).exit).toBe(2);
});

test("a look's text is read again by the line it ends on, with no replay sent", async () => {
	const shop = await twoJudged();
	const [, name = ""] = shop.cases();
	const look = await shop.tryIt(shop.worktree("c", "a look at it"), {
		only: name,
	});
	const lines = look.text.split("\n");
	const [, address = ""] =
		/^ {2}all of it again, nothing sent: gbench show (\S+)$/.exec(
			lines.at(-1) ?? "",
		) ?? [];
	expect(address).toEndWith(`/${name}`);
	const sent = shop.sent.length;
	const again = show(shop, address);
	expect(again.exit).toBe(0);
	for (const line of again.text.split("\n")) expect(lines).toContain(line);
	expect(again.text).toContain("a look at it");
	expect(shop.sent).toHaveLength(sent);
	// it stays the look's: no version of the experiment, no count
	const [experiment] = shop.records.experiments.list();
	expect(experiment?.setup.versions).toHaveLength(3);
});
