// `gbench try <version> --stop`: a version started too soon stops at once, nothing more of it is sent, and the experiment
// stands as if it had never been tried; one already judged keeps its result.
import { expect, setDefaultTimeout, test } from "bun:test";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { versionNumbersOf } from "../records";
import { judgeVerbOf } from "./judge-verb";
import { Overview } from "./overview";
import { answerJudgeFile, shopWith } from "./shop.fixture";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";
import { casesOfVersions, wantedOf } from "./waves";
import { Work } from "./work";

// git runs several times a version
setDefaultTimeout(30_000);

const SOON = "Monday it comes, thank you";
type Shop = ReturnType<typeof shopWith>;

/** `gbench try …` as it is typed, read and answered in the experiment's own numbers. */
const typed = (
	shop: Shop,
	word: string,
	flags: Record<string, string | boolean> = {},
): Promise<VerbAnswer> =>
	inOwnNumbers(tryVerbOf(shop.ways))(shop.context, {
		verb: "try",
		args: [word],
		typed: word,
		flags,
		folder: shop.folder,
	});

/** The replays of any version but the original held until let go. */
function held(shop: Shop) {
	const gate = { out: 0, release: () => {} };
	let isOpen = false;
	const open = new Promise<void>((resolve) => {
		gate.release = () => {
			isOpen = true;
			resolve();
		};
	});
	const given = shop.ways.sender;
	shop.ways.sender = (records, reach) => {
		const sender = given?.(records, reach);
		if (!sender) throw new Error("the shop has its sender");
		return {
			...sender,
			replay: async (target, found, id) => {
				if (!isOpen && !id.includes("/original/")) {
					gate.out++;
					await open;
				}
				return sender.replay(target, found, id);
			},
		};
	};
	return gate;
}

/** What the page shows of the experiment, but for its times. */
const shownOf = (shop: Shop) => {
	const [each] = Overview.of(shop.records).experiments;
	const { shown } = versionNumbersOf(
		shop.records,
		shop.records.experiments.get(1),
	);
	return {
		versions: each?.versions.map(({ name, stands, progress }) => ({
			name: shown(name),
			stands,
			isAtWork: progress !== undefined,
		})),
		comparisons: each?.comparisons.map(({ a, b }) => shown(`${a} ${b}`)),
	};
};

test("started too soon, stopped mid-replay: its caller is answered, nothing more is sent, it counts in nothing; the next one tried is v1, from its first replay", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(typed(shop, "original", { cases: "6" }));
	const before = shownOf(shop);
	const gate = held(shop);
	const folder = shop.worktree("a", SOON);
	const running = typed(shop, folder, { cases: "6" });
	while (!gate.out) await Bun.sleep(5);
	const sent = shop.sent.length;
	const stopped = await typed(shop, "v1", { stop: true });
	expect(stopped.exit).toBe(EXIT.done);
	expect(stopped.text).toContain("stopped, nothing more is sent");
	expect(stopped.text).toContain("as if never tried");
	const left = await running;
	expect(left).toMatchObject({ exit: EXIT.done, next: ["gbench show"] });
	expect(left.text).toStartWith("stopped, as gbench try --stop asked");
	expect(Work.isUnderway(shop.records)).toBe(false);
	expect(shownOf(shop)).toEqual(before);
	// its judging agent has nothing to wait for
	expect(
		await judgeVerbOf({ answerMs: 2_000, startMs: 50 })(shop.context),
	).toMatchObject({ exit: EXIT.done, text: "nothing left to judge" });
	gate.release();
	while (Work.inFlight(shop.records)) await Bun.sleep(5);
	// what was out alone came back
	expect(shop.sent.length).toBeLessThanOrEqual(sent + gate.out);
	expect(shownOf(shop)).toEqual(before);
	const setup = shop.records.experiments.get(1)?.setup;
	expect(setup && casesOfVersions(setup)).toEqual([]);
	// the new idea, in the same folder
	shop.commit(folder, "your order comes Tuesday, thank you");
	const next = await shop.judged(typed(shop, folder, { cases: "6" }));
	expect(next.exit).toBe(EXIT.done);
	expect(next.text).toStartWith("exp:1 · v1 · ");
	expect(shownOf(shop).versions?.map(({ name }) => name)).toEqual([
		"original",
		"v1",
	]);
});

test("stopped while its judges read, it goes, and tried again by its commit it has the replays it had, none sent twice", async () => {
	const shop = shopWith();
	await shop.start();
	const running = typed(shop, shop.worktree("a", SOON), { cases: "6" });
	const files = async () =>
		(
			(await judgeVerbOf({ answerMs: 3_000, startMs: 100 })(shop.context))
				.data as { files?: string[] }
		).files ?? [];
	const given = await files();
	expect(given.length).toBeGreaterThan(0);
	const sent = shop.sent.length;
	const stopped = await typed(shop, "v1", { stop: true });
	expect((await running).exit).toBe(EXIT.done);
	expect(shownOf(shop).versions?.map(({ name }) => name)).toEqual(["original"]);
	// the original keeps the replays it was sent for it, on the six cases asked
	const setup = shop.records.experiments.get(1)?.setup;
	expect(setup && [...wantedOf(setup, "original").values()]).toEqual(
		Array(6).fill(3),
	);
	const stands = shownOf(shop).versions?.[0]?.stands ?? [];
	expect(stands.filter((each) => each !== "not tried")).toHaveLength(6);
	// its judges, at work still, answer after
	for (const file of given) answerJudgeFile(file);
	const commit = /gbench try ([0-9a-f]{7}) takes/.exec(stopped.text)?.[1] ?? "";
	expect(commit).not.toBe("");
	const again = await shop.judged(typed(shop, commit, { cases: "6" }));
	expect(again.exit).toBe(EXIT.done);
	expect(again.text).toStartWith("exp:1 · v1 · ");
	expect(shop.sent).toHaveLength(sent);
});

test("one judged keeps its result; nothing at work is refused, and says so", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(typed(shop, shop.worktree("a", SOON), { cases: "3" }));
	const before = shownOf(shop);
	const judged = await typed(shop, "v1", { stop: true });
	expect(judged.exit).toBe(EXIT.refused);
	expect(judged.text).toContain("it is judged: its result stays");
	// more cases of it, stopped
	const gate = held(shop);
	const more = typed(shop, "v1", { cases: "6" });
	while (!gate.out) await Bun.sleep(5);
	const stopped = await typed(shop, "v1", { stop: true });
	expect(stopped).toMatchObject({ exit: EXIT.done });
	expect(stopped.text).toContain("gbench try v1 goes on");
	expect((await more).exit).toBe(EXIT.done);
	gate.release();
	while (Work.inFlight(shop.records)) await Bun.sleep(5);
	expect(shownOf(shop).comparisons).toEqual(before.comparisons);
	expect(shownOf(shop).versions?.map(({ name }) => name)).toEqual([
		"original",
		"v1",
	]);
	// a folder nothing was tried from, while v1 is there
	const other = shop.worktree("b", "late");
	expect(await typed(shop, other, { stop: true })).toMatchObject({
		exit: EXIT.refused,
	});
	expect(
		versionNumbersOf(shop.records, shop.records.experiments.get(1)).next,
	).toBe("v2");
});
