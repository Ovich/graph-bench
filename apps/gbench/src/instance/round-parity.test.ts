// Round parity (sequential-testing SQ6, SQ10): a round in waves, its stage words, tallies, not-replayed words and the
// confirmations left, said alike by bare gbench, show exp:N and the page.
import { afterEach, expect, test } from "bun:test";
import { stopAll } from "./status-parity.fixture";

afterEach(stopAll);

/** sequential-testing SQ6: a shop whose experiment plans its waves at start, v1's round in waves recorded as begun now. */
async function shopInWaves() {
	const { shopWith } = await import("../experiment/shop.fixture");
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	const plan = shop.records.experiments.get(1)?.setup.waves?.conversations;
	expect(plan?.length).toBeGreaterThan(1);
	const begun = {
		wave0: [],
		tries: [{ at: new Date().toISOString() }],
		done: [],
	};
	shop.records.experiments.round(1, "v1", begun);
	return { shop, plan: plan ?? [], begun };
}

test("SQ6 P1 parity: a round's stage words with its wave, said alike by bare gbench, show exp:N's now: and the page's stage", async () => {
	const { Overview } = await import("../experiment/overview");
	const { experimentBriefLines } = await import("../experiment/brief-lines");
	const { showExperiment } = await import("../experiment/show-verb");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { shop } = await shopInWaves();
	// v1's replays let through one at a time, so the line is read mid-way
	const gates: (() => void)[] = [];
	const made = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = made?.(records, reach) as ReturnType<
			NonNullable<typeof made>
		>;
		return {
			...sender,
			replay: async (...args: Parameters<typeof sender.replay>) => {
				await new Promise<void>((pass) => gates.push(pass));
				return sender.replay(...args);
			},
		};
	};
	const line = shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	try {
		for (let i = 0; i < 300 && gates.length < 1; i++) await Bun.sleep(10);
		gates.shift()?.();
		for (let i = 0; i < 300 && gates.length < 2; i++) await Bun.sleep(10);
		const words = Overview.stageNow(shop.records)?.words ?? "";
		expect(words).toMatch(
			/^replaying v1 · (quick look|wave \d of \d) · \d+ of \d+ replays/,
		);
		const page = (await experimentsOverviewResponse(shop.records).json()) as {
			experiments: { stage: { words: string; wave?: unknown } }[];
		};
		expect(page.experiments[0]?.stage.words).toBe(words);
		expect(page.experiments[0]?.stage.wave).toMatchObject({
			k: expect.any(Number),
		});
		expect(
			experimentBriefLines(shop.records).find((each) =>
				each.startsWith("experiment exp:1"),
			),
		).toContain(words);
		const shown = showExperiment(shop.context, {
			verb: "show",
			args: ["exp:1"],
			flags: {},
			folder: shop.folder,
		}).text;
		expect(shown).toContain(`  now: ${words}`);
	} finally {
		for (let i = 0; i < 2000; i++) {
			for (const pass of gates.splice(0)) pass();
			const settled = await Promise.race([
				line.then(() => true),
				Bun.sleep(20).then(() => false),
			]);
			if (settled) break;
		}
	}
}, 60_000);

test("SQ6 P4 parity: a stopped round's wave tallies and its not-replayed words, said alike by show exp:N's round lines and the page's RoundView", async () => {
	const { showExperiment } = await import("../experiment/show-verb");
	const { notReplayedWordsOf } = await import("@graph-bench/contracts");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { shop, plan, begun } = await shopInWaves();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	const whole = shop.records.comparisons
		.of(1)
		.findLast(({ setup }) => setup.b === "v1" && setup.a !== "v1");
	const at = new Date().toISOString();
	// judged on the whole comparison as waves 0 and 1, then stopped for futility
	shop.records.experiments.round(1, "v1", {
		...begun,
		tries: [{ ...begun.tries[0], at: begun.tries[0]?.at ?? at, endedAt: at }],
		done: [0, 1].map((wave) => ({
			wave,
			comparison: whole?.n ?? 0,
			at,
			round: 1,
		})),
		stopped: { afterWave: 1, why: "futility", at },
	});
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: {
			versions: {
				name: string;
				round?: import("@graph-bench/contracts").RoundView;
			}[];
		}[];
	};
	const round = page.experiments[0]?.versions.find(
		({ name }) => name === "v1",
	)?.round;
	expect(round?.stopped?.afterWave).toBe(1);
	// each conversation by its label, the case labels' (SQ7)
	expect(round?.waves[1]?.conversations[0]?.label).toEqual(expect.any(String));
	const tallies = (round?.waves ?? []).flatMap(({ tally }) =>
		tally ? [tally.words] : [],
	);
	expect(tallies).toHaveLength(2);
	const left = (round?.waves ?? []).filter(
		({ state }) => state === "not replayed",
	);
	expect(left.map(({ wave }) => wave)).toEqual(
		plan.slice(1).map((_, at) => at + 2),
	);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["exp:1"],
		flags: {},
		folder: shop.folder,
	}).text;
	for (const words of tallies) expect(shown).toContain(` · ${words} · `);
	expect(shown).toContain(
		notReplayedWordsOf({
			version: "v1",
			first: left[0]?.wave ?? -1,
			last: left.at(-1)?.wave ?? -1,
			conversations: round?.stopped?.notReplayed.conversations ?? -1,
			replays: round?.stopped?.notReplayed.replays ?? -1,
			judgments: round?.stopped?.notReplayed.judgments ?? -1,
			after: "stop",
		}).show,
	);
	expect(shown).toContain("· decided the stop");
}, 60_000);

test("SQ10 P6 parity: the held-back confirmations left, said alike by show exp:N's head and the page's experiments list (/api/experiments)", async () => {
	const { showExperiment } = await import("../experiment/show-verb");
	const { confirmationsLeftWordsOf } = await import("@graph-bench/contracts");
	const { experimentsOverviewResponse } = await import("./experiments-route");
	const { shopWith } = await import("../experiment/shop.fixture");
	const shop = shopWith({});
	await shop.judged(shop.start());
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: { confirmationsLeft?: number }[];
	};
	const left = page.experiments[0]?.confirmationsLeft;
	// the shop's held-back conversations allow one confirmation, none taken yet
	expect(left).toBe(1);
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["exp:1"],
		flags: {},
		folder: shop.folder,
	}).text;
	// the page's list says the same words (project-list.tsx's Results, contracts' confirmationsLeftWordsOf)
	expect(shown).toContain(confirmationsLeftWordsOf(left));
}, 60_000);
