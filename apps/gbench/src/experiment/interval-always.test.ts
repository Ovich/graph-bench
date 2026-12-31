// The interval always shows: a version's result rests on every case judged of it, whatever wave brought it and whether a
// name or a count did, from the first one on; and a further wave only adds.
import { afterEach, expect, setDefaultTimeout, test } from "bun:test";
import type { CriterionVerdict } from "@graph-bench/contracts";
import { judgeVerbOf } from "./judge-verb";
import { Overview } from "./reading/overview";
import { answerJudgeFile, type Shop, shopWith } from "./shop.fixture";

// git runs several times a version
setDefaultTimeout(60_000);

const open: Shop[] = [];
const startedWith = async (conversations: number) => {
	const shop = shopWith({ conversations });
	open.push(shop);
	await shop.start();
	return shop;
};
afterEach(() => {
	for (const shop of open.splice(0)) shop.records.close();
});

const SOONER = "thank you, Monday it comes";
const names = (from: number, to: number) =>
	Array.from({ length: to - from + 1 }, (_, at) => `r${from + at}`).join(",");
/** What the page is sent of the version's comparison, as JSON carries it. */
const verdictsSent = ({ records }: Shop): Partial<CriterionVerdict>[] =>
	JSON.parse(
		JSON.stringify(
			Overview.of(records).experiments[0]?.comparisons.findLast(
				({ b }) => b === "v1",
			)?.verdicts ?? [],
		),
	);

test("16 cases over three waves, 12 of them picked, 48 replays: all of them counted, on every criterion", async () => {
	const shop = await startedWith(16);
	const folder = shop.worktree("a", SOONER);
	await shop.judged(shop.tryIt(folder, { cases: names(1, 6) }));
	await shop.judged(shop.tryIt("v1", { cases: names(7, 12) }));
	await shop.judged(shop.tryIt("v1", { cases: names(13, 16) }));
	const verdicts = verdictsSent(shop);
	expect(verdicts.length).toBeGreaterThan(1);
	for (const verdict of verdicts) {
		expect(verdict).toMatchObject({ n: 16, cases: 16 });
		const { better = 0, same = 0, worse = 0 } = verdict.went ?? {};
		expect(better + same + worse).toBe(48);
		const { low, high } = verdict.winRate ?? verdict.difference ?? {};
		expect(low).toBeNumber();
		expect(high).toBeNumber();
	}
});

test("one picked case: every criterion has its point and an interval, sent as numbers", async () => {
	const shop = await startedWith(3);
	await shop.judged(
		shop.tryIt(shop.worktree("a", SOONER), { cases: names(2, 2) }),
	);
	const verdicts = verdictsSent(shop);
	expect(verdicts.length).toBeGreaterThan(1);
	for (const verdict of verdicts) {
		const { value, low, high } = verdict.winRate ?? verdict.difference ?? {};
		for (const each of [value, low, high]) expect(each).toBeNumber();
		expect(verdict.standing).not.toBe("better");
	}
});

test("a second and a third wave, picked and drawn mixed, only add: nothing counted goes down, while they are judged neither", async () => {
	const shop = await startedWith(12);
	const least = new Map<string, number[]>();
	let looks = 0;
	const look = (when: string) => {
		for (const { reading = "", ...verdict } of verdictsSent(shop)) {
			const { better = 0, same = 0, worse = 0 } = verdict.went ?? {};
			const now = [verdict.cases ?? 0, better + same + worse];
			const before = least.get(reading) ?? [0, 0];
			for (const [at, count] of now.entries())
				expect([when, reading, count >= (before[at] ?? 0)]).toEqual([
					when,
					reading,
					true,
				]);
			least.set(reading, now);
			looks++;
		}
	};
	const judge = judgeVerbOf({ answerMs: 2_000, startMs: 150, pollMs: 5 });
	const folder = shop.worktree("a", SOONER);
	for (const [wave, cases] of [names(3, 4), "6", names(9, 11)].entries()) {
		const answer = shop.tryIt(wave ? "v1" : folder, { cases });
		for (;;) {
			look(`wave ${wave + 1}, before its judges`);
			const { data, exit } = await judge(shop.context);
			const { files } = (data ?? {}) as { files?: string[] };
			// one answered at a time, the page looked at after each
			for (const file of files ?? []) {
				answerJudgeFile(file);
				look(`wave ${wave + 1}, judging`);
			}
			if (!files && exit === 0) break;
		}
		await answer;
		look(`wave ${wave + 1}, judged`);
	}
	expect(looks).toBeGreaterThan(20);
	expect([...least.values()].map(([cases]) => cases)).toEqual([9, 9, 9]);
});
