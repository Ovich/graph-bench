// swarm/next item 2: a version's round, one wave today, is where it stands: the stage the page, show and the bare status
// read carries the round's counts, at every point of its track, and a line's replay count is the round's.
import { expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Compare } from "../compare";
import type { ExperimentRecord } from "../records";
import { experimentBriefLines } from "./brief-lines";
import { replaysInOf } from "./held-replays";
import { Overview } from "./overview";
import { roundOf } from "./round";
import { FILE, type Shop, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";

const FIRST = "Monday it comes, thank you";

const experimentOf = (shop: Shop) =>
	shop.records.experiments.get(1) as ExperimentRecord;

const versionOf = (shop: Shop, name: string) =>
	Overview.of(shop.records).experiments[0]?.versions.find(
		(each) => each.name === name,
	);

const countOf = ({ done, of }: { done: number; of: number }) => ({
	done,
	of,
});

/** The version's round as its records hold it, judged in the comparisons it is `b` of. */
const roundOn = (shop: Shop, name: string) =>
	roundOf(shop.records, experimentOf(shop), name, {
		comparisons: shop.records.comparisons
			.of(1)
			.filter(({ setup }) => setup.b === name && setup.a !== setup.b),
		drawnBefore: 0,
	});

/** A sender whose replays wait to be let through, so a line can be read mid-way. */
function gated(shop: Shop) {
	const gates: (() => void)[] = [];
	const made = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = made?.(records, reach) as NonNullable<typeof made> extends (
			...args: never[]
		) => infer S
			? S
			: never;
		return {
			...sender,
			replay: async (...args: Parameters<typeof sender.replay>) => {
				await new Promise<void>((pass) => gates.push(pass));
				return sender.replay(...args);
			},
		};
	};
	const inFlight = async (count: number) => {
		for (let i = 0; i < 300 && gates.length < count; i++) await Bun.sleep(10);
		expect(gates.length).toBe(count);
	};
	const settle = async (line: Promise<unknown>) => {
		for (;;) {
			for (const pass of gates.splice(0)) pass();
			const settled = await Promise.race([
				line.then(() => true),
				Bun.sleep(20).then(() => false),
			]);
			if (settled) return;
		}
	};
	return { gates, inFlight, settle };
}

test("not started, then replays mid-way: the quick look first, each worked conversation's first case once, and the stage counts its replays", async () => {
	const shop = shopWith({ conversations: 6 });
	await shop.judged(shop.start());
	const { gates, inFlight, settle } = gated(shop);
	const line = shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	try {
		await inFlight(1);
		// v1 kept, none of its replays in: not started
		const notStarted = roundOn(shop, "v1");
		expect(notStarted.waves).toHaveLength(1);
		const quickLook = experimentOf(shop).setup.rounds?.v1?.wave0 ?? [];
		expect(notStarted.waves[0]?.cases).toEqual(quickLook);
		expect(quickLook).toHaveLength(6);
		expect(
			countOf(notStarted.waves[0]?.replays ?? { done: -1, of: -1 }),
		).toEqual({
			done: 0,
			of: 6,
		});
		gates.shift()?.();
		await inFlight(4);
		gates.shift()?.();
		gates.shift()?.();
		// the quick look's last 3: it holds 6 replays in all
		await inFlight(3);
		const [wave] = roundOn(shop, "v1").waves;
		expect(countOf(wave?.replays ?? { done: -1, of: -1 })).toEqual({
			done: 3,
			of: 6,
		});
		// the stage counts the quick look under way; its replays the round's so far, of all it may send
		expect(versionOf(shop, "v1")?.stage).toMatchObject({
			kind: "version-replays",
			at: 2,
			replays: { done: 3, of: 18 },
			done: 3,
			of: 6,
			unit: "replays",
		});
	} finally {
		await settle(line);
	}
}, 60_000);

test("judging: the wave's replays all in, its judgments the stage's count", async () => {
	const shop = shopWith({ conversations: 12 });
	await shop.judged(shop.start());
	const line = shop.tryIt(shop.worktree("a", FIRST));
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		if (Compare.filesToJudge(shop.records, 1).length) break;
	}
	const stage = versionOf(shop, "v1")?.stage;
	const [wave] = roundOn(shop, "v1").waves;
	expect(stage?.kind).toBe("judging");
	// the quick look's replays all in; its judgments the stage's count, the round's replays so far beside it
	expect(countOf(wave?.replays ?? { done: -1, of: -1 })).toEqual({
		done: 6,
		of: 6,
	});
	expect(stage?.replays).toEqual({ done: 6, of: 18 });
	expect({ done: stage?.done, of: stage?.of }).toEqual(
		countOf(wave?.judgments ?? { done: -1, of: -1 }),
	);
	expect(stage?.unit).toBe("judgments");
	await shop.judged(line);
	const judged = versionOf(shop, "v1")?.stage;
	expect(judged).toMatchObject({ kind: "judging", words: "v1 judged" });
	expect(judged?.judgments).toEqual(
		countOf(roundOn(shop, "v1").waves[0]?.judgments ?? { done: -1, of: -1 }),
	);
}, 60_000);

test("held-back check, then ended: what confirms it is the round's confirming count; the experiment's stage ended", async () => {
	const shop = shopWith({ conversations: 24 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	await shop.judged(shop.finish(worktree));
	const round = roundOn(shop, "v1");
	expect(round.waves).toHaveLength(1);
	const stage = versionOf(shop, "v1")?.stage;
	expect(stage).toMatchObject({
		kind: "held-back-check",
		at: 4,
		words: "held-back check done",
	});
	expect(stage?.replays).toEqual(
		countOf(round.confirming ?? { done: -1, of: -1 }),
	);
	expect(Overview.of(shop.records).experiments[0]?.stage).toMatchObject({
		kind: "ended",
		at: 5,
	});
}, 60_000);

test("a re-ask round: the judgments asked again are the stage's judgments, one count", async () => {
	const shop = shopWith();
	mkdirSync(join(shop.folder, "readers"), { recursive: true });
	const reader = (body: string) =>
		writeFileSync(
			join(shop.folder, "readers", "own.mjs"),
			`export default ({ nodes: [{ output }] }) => ${body};`,
		);
	reader("output.reply ?? output");
	shop.write(`${FILE}  read: ./readers/own.mjs\n`);
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	reader('"says: " + (output.reply ?? output)');
	const line = shop.start();
	for (let i = 0; i < 300; i++) {
		await Bun.sleep(20);
		if (Compare.filesToJudge(shop.records, 1).length) break;
	}
	const stage = Overview.of(shop.records).experiments[0]?.stage;
	expect(stage?.kind).toBe("judging");
	expect(stage?.judgments).toEqual({
		done: stage?.done ?? -1,
		of: stage?.of ?? -1,
	});
	expect(stage?.of).toBeGreaterThan(0);
	await shop.judged(line);
}, 60_000);

test("a second finish on cases worked on counts the fresh replays it sends; the round counts those it holds", async () => {
	const shop = shopWith({ conversations: 8 });
	await shop.judged(shop.start());
	const worktree = shop.worktree("a", FIRST);
	await shop.judged(shop.tryIt(worktree));
	await shop.judged(shop.finish(worktree));
	const experiment = experimentOf(shop);
	const asked = {
		n: 1,
		cases: experiment.setup.cases.tuning,
		versions: ["v1"],
		replays: experiment.setup.replays,
		through: "send",
		isFresh: true,
	};
	// the round: the fresh replays held confirm it, read by its confirming comparison or not
	expect(
		countOf(roundOn(shop, "v1").confirming ?? { done: -1, of: -1 }),
	).toEqual({ done: 24, of: 24 });
	expect(countOf(replaysInOf(shop.records, asked))).toEqual({
		done: 24,
		of: 24,
	});
	// a line sending fresh replays again needs new ones: those read count none of it
	expect(
		countOf(replaysInOf(shop.records, { ...asked, isUnreadOnly: true })),
	).toEqual({ done: 0, of: 24 });
}, 60_000);

test("parity: bare gbench, show exp:N --json and the page's stage carry the round's counts", async () => {
	const { experimentsOverviewResponse } = await import(
		"../instance/experiments-route"
	);
	const shop = shopWith({ conversations: 12 });
	await shop.judged(shop.start());
	await shop.judged(shop.tryIt(shop.worktree("a", FIRST)));
	const [wave] = roundOn(shop, "v1").waves;
	const counts = {
		replays: countOf(wave?.replays ?? { done: -1, of: -1 }),
		judgments: countOf(wave?.judgments ?? { done: -1, of: -1 }),
	};
	const page = (await experimentsOverviewResponse(shop.records).json()) as {
		experiments: {
			stage: { replays?: unknown; judgments?: unknown; words: string };
		}[];
	};
	const shown = showExperiment(shop.context, {
		verb: "show",
		args: ["exp:1"],
		flags: { json: true },
		folder: shop.folder,
	});
	const show = (
		shown.data as { stage?: { replays?: unknown; judgments?: unknown } }
	).stage;
	expect({
		page: {
			replays: page.experiments[0]?.stage.replays,
			judgments: page.experiments[0]?.stage.judgments,
		},
		show: { replays: show?.replays, judgments: show?.judgments },
	}).toEqual({ page: counts, show: counts });
	// the bare status says the page's stage words, which count the round's judgments
	expect(
		experimentBriefLines(shop.records).find((each) =>
			each.startsWith("experiment exp:1"),
		),
	).toContain(page.experiments[0]?.stage.words);
	expect(page.experiments[0]?.stage.words).toBe("v1 judged");
}, 60_000);
