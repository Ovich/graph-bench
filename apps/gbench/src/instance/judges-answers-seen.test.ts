// A judge's answers on the page (page-apart#D1): the machinery's watch reads them in while a page is open, no agent there;
// the page's own read takes none in.
import { expect, setDefaultTimeout, test } from "bun:test";
import type { ComparisonDetail } from "@graph-bench/contracts";
import { Compare } from "../compare";
import { answerAsPanel, shopWith } from "../experiment/shop.fixture";
import { Work } from "../experiment/work";
import { freeLoopbackPort } from "../lib/free-port";
import { JUDGE_WATCH_EVERY_MS, startJudgeWatch } from "./judge-watch";
import { serveBench } from "./served-bench.fixture";
import type { InstanceContext } from "./verb-routes";

setDefaultTimeout(60_000);

test("a judge's answer is on the page within a tick with a page open and no agent; the page's read alone takes none in", async () => {
	const shop = shopWith();
	await shop.start();
	// no panel beside it: its judge files wait, and its line ends
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	await shop.tryIt(shop.worktree("a", "Monday it comes, thank you"));
	Work.handed(shop.records).clear();
	const waiting = Compare.comparisonsToJudge(shop.records, 1).filter(
		({ setup }) => setup.a !== setup.b,
	);
	const n = waiting[0]?.n as number;
	const pagePort = freeLoopbackPort();
	const context = shop.context as InstanceContext;
	const bench = await serveBench({
		folder: shop.folder,
		pagePort,
		secret: "s",
		verbContext: context,
		onStopAsked: () => undefined,
	});
	const pages = { open: 0 };
	const watch = startJudgeWatch(context, () => pages.open);
	try {
		const answersKept = () => shop.records.comparisons.judgements(n).length;
		const pairsRead = async () => {
			const read = await fetch(
				`http://127.0.0.1:${pagePort}/api/comparisons/${n}`,
			);
			const { pairs } = (await read.json()) as ComparisonDetail;
			return pairs.filter(({ readings }) =>
				readings.some(
					({ reading, pending }) => reading === "says when" && !pending,
				),
			).length;
		};
		const before = answersKept();
		expect(await pairsRead()).toBe(0);
		for (const { path } of Compare.waitingFiles(
			shop.records,
			waiting[0] as (typeof waiting)[number],
		))
			answerAsPanel(shop.records, path);
		// nobody looks: read, and read again past a tick, nothing is taken in
		expect(await pairsRead()).toBe(0);
		await Bun.sleep(JUDGE_WATCH_EVERY_MS + 200);
		expect([await pairsRead(), answersKept()]).toEqual([0, before]);
		pages.open = 1;
		await Bun.sleep(JUDGE_WATCH_EVERY_MS + 200);
		expect(answersKept()).toBeGreaterThan(before);
		expect(await pairsRead()).toBeGreaterThan(0);
	} finally {
		watch.stop();
		await bench.stop();
	}
});
