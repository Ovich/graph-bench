// runs-cases-waves#D36: from an experiment opened on a goal to its first version judged, the page's top line and the
// original's row always say something. The page's own words are asked at every answer the bench gives on the way.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import { join } from "node:path";
import type { OverviewExperiment } from "@graph-bench/contracts";
import { Halts } from "./halts";
import { Overview } from "./overview";
import { FILE, type Shop, type ShopMade, shopWith } from "./shop.fixture";

// git runs several times a version
setDefaultTimeout(60_000);

const open: Shop[] = [];
const shopOf = (made?: ShopMade) => {
	const shop = shopWith(made);
	open.push(shop);
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

/** The page's line (apps/page/src/experiment/now-line.tsx), loaded by its path: this package's typecheck stays its own. */
const { goingOnIn } = (await import(
	join(import.meta.dir, "../../../page/src/experiment/now-line.tsx")
)) as {
	goingOnIn: (
		experiment: OverviewExperiment,
		now: number,
	) => { what: string; far: string; row?: string } | undefined;
};

/** The rubric written, on what is played since it opened. */
const ASKING = FILE.replace("  cases: { from: recording:1 }\n", "");
/** The goal and the step alone. */
const GOAL = ASKING.replace(/ {2}better:\n[\s\S]*?(?= {2}may pay for)/, "");
const SOONER = "Monday it comes, thank you";

/** What the page says at each answer from here on, the same said once; `nothing`: no line, or no word in the row. */
function said(shop: Shop) {
	const lines: string[] = [];
	const look = () => {
		const [experiment] = Overview.of(shop.records).experiments;
		if (!experiment) return;
		const its = goingOnIn(experiment, Date.now());
		const isFirst = experiment.versions.length === 1;
		const words =
			its && (its.row || !isFirst)
				? [its.what, its.far, ...(isFirst ? [`(${its.row})`] : [])]
						.filter(Boolean)
						.join(" ")
				: "nothing";
		if (process.env.W3)
			console.log(
				words,
				"| stage",
				JSON.stringify(experiment.stage?.words),
				experiment.stage?.at,
				"now",
				experiment.now?.what,
			);
		if (lines.at(-1) !== words) lines.push(words);
	};
	// a replay, or a run of a judge, sees its own moment
	shop.ways.onReplay = look;
	return {
		lines,
		/** Looked at all along the line, as a page left open does. */
		during: async <Answer>(line: Promise<Answer>) => {
			const looks = setInterval(look, 5);
			const answer = await line.finally(() => clearInterval(looks));
			look();
			return answer;
		},
		/** The agent pauses here. */
		pause: () => {
			look();
			return lines.at(-1);
		},
	};
}

test("opened, played, replayed, the rubric written, judged, v1 tried and judged: a line and a row's word at every answer, a pause between two commands too", async () => {
	const shop = shopOf({ conversations: 1 });
	const page = said(shop);
	shop.write(GOAL);
	await page.during(shop.start());
	shop.record(12);
	expect(page.pause()).toBe(
		"12 new cases not replayed yet (12 new cases, not replayed yet)",
	);
	await page.during(shop.tryIt("original", { cases: "3" }));
	expect(page.pause()).toStartWith("Next: the rubric");
	shop.write(ASKING);
	await page.during(shop.start());
	expect(page.pause()).toBe(
		"Next: judging the original The rubric is written, the replays below are not judged yet. (9 replays, not judged yet)",
	);
	await page.during(shop.judged(shop.tryIt("original", { cases: "3" })));
	expect(page.pause()).toStartWith("Done: the original is judged on 3 cases.");
	await page.during(
		shop.judged(shop.tryIt(shop.worktree("a", SOONER), { cases: "3" })),
	);
	expect(page.pause()).toStartWith("Done: v1 on 3 of 12 cases");
	expect(page.lines).not.toContain("nothing");
});

test("left part way: what stopped it, a version tried before any rubric, then its rubric written, then no judge there", async () => {
	const shop = shopOf({ conversations: 1 });
	const page = said(shop);
	shop.write(GOAL);
	await shop.start();
	shop.record(6);
	shop.ways.crashOn = () => "the shop is closed";
	Halts.note(
		shop.records,
		"try",
		await page.during(shop.tryIt("original", { cases: "3" })),
	);
	expect(page.pause()).toBe("Stopped 3 replays in a row failed (stopped)");
	shop.ways.crashOn = undefined;
	await page.during(shop.tryIt(shop.worktree("a", SOONER), { cases: "3" }));
	expect(page.pause()).toBe(
		"Next: the rubric v1 is judged once it is written.",
	);
	shop.write(ASKING);
	await page.during(shop.start());
	expect(page.pause()).toBe("Next: judging v1 Not judged on this rubric yet.");
	// no judging agent beside it
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 60_000 };
	Halts.note(shop.records, "try", await page.during(shop.tryIt("v1")));
	expect(page.pause()).toStartWith("Waiting for a judge ");
	expect(page.lines).not.toContain("nothing");
});
