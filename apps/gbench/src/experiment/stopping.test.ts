// `gbench try <version> --stop`: a version started too soon stops at once, nothing more of it is sent, and the experiment
// stands as if it had never been tried; one already judged keeps its result.
import { expect, setDefaultTimeout, test } from "bun:test";
import { EXIT, type VerbAnswer } from "@graph-bench/contracts";
import { git } from "../lib/git-fixture";
import { type ExperimentRecord, versionNumbersOf } from "../records";
import { Experiment } from ".";
import { judgeVerbOf } from "./judge-verb";
import { Overview } from "./reading/overview";
import { replaysOf } from "./reading/replay-pairs";
import { casesOfVersions, wantedOf } from "./reading/waves";
import { answerJudgeFile, shopWith } from "./shop.fixture";
import { showExperiment } from "./show-verb";
import { tryVerbOf } from "./try-verb";
import { inOwnNumbers } from "./version-numbers";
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

test("started too soon, stopped mid-replay: its caller is answered, nothing more is sent, it counts in nothing; the next one tried is v2, from its first replay", async () => {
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
	// its judging panel has nothing to wait for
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
	expect(next.text).toStartWith("exp:1 · v2 · ");
	expect(shownOf(shop).versions?.map(({ name }) => name)).toEqual([
		"original",
		"v2",
	]);
});

test("stopped while its judges read, it goes, and tried again by its commit it has the replays it had, none sent twice", async () => {
	const shop = shopWith();
	await shop.start();
	const folder = shop.worktree("a", SOON);
	const commit = git(folder, "rev-parse", "HEAD").trim();
	const running = typed(shop, folder, { cases: "6" });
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
	// beside the list, under its number, with the replays it has: in no count
	const [each] = Overview.of(shop.records).experiments;
	expect(each?.stoppedEarly).toMatchObject([
		{ name: "v1", isStoppedEarly: true },
	]);
	expect(each?.stoppedEarly?.[0]?.progress).toBeUndefined();
	expect(
		each?.stoppedEarly?.[0]?.stands?.filter((its) => its !== "not tried"),
	).toHaveLength(6);
	expect(
		showExperiment(shop.context, {
			verb: "show",
			args: [],
			flags: {},
			folder: shop.folder,
		}).text,
	).toMatch(/v1 · .* · stopped, counts in nothing/);
	// the original keeps the replays it was sent for it, on the six cases asked
	const setup = shop.records.experiments.get(1)?.setup;
	expect(setup && [...wantedOf(setup, "original").values()]).toEqual(
		Array(6).fill(3),
	);
	const stands = shownOf(shop).versions?.[0]?.stands ?? [];
	expect(stands.filter((each) => each !== "not tried")).toHaveLength(6);
	// its judges, at work still, answer after
	for (const file of given) answerJudgeFile(file);
	expect(stopped.text).toContain("gbench try v1 takes this one up again");
	const again = await shop.judged(
		typed(shop, commit.slice(0, 9), { cases: "6" }),
	);
	expect(again.exit).toBe(EXIT.done);
	expect(again.text).toStartWith("exp:1 · v1 · ");
	expect(Overview.of(shop.records).experiments[0]?.stoppedEarly).toBe(
		undefined,
	);
	expect(shop.sent).toHaveLength(sent);
});

test("where the project has tried others before, one stopped has the experiment's number on the page, as the next ones do", async () => {
	const shop = shopWith();
	await shop.start();
	await shop.judged(typed(shop, "original", { cases: "6" }));
	// seven tried in experiments before this one: its first is kept as the project's v8
	const original = shop.records.versions.get("original");
	shop.records.versions.put({
		name: "v7",
		ref: "before",
		commit: "7".repeat(40),
		worktree: original?.worktree ?? "",
		why: "tried before",
		original: false,
	});
	const running = typed(shop, shop.worktree("a", SOON), { cases: "6" });
	const { data } = await judgeVerbOf({ answerMs: 3_000, startMs: 100 })(
		shop.context,
	);
	expect((data as { files?: string[] }).files?.length).toBeGreaterThan(0);
	await typed(shop, "v1", { stop: true });
	await running;
	expect(shop.records.experiments.get(1)?.setup.stopped).toHaveProperty("v8");
	const each = Overview.shown(shop.records, 1);
	expect(each?.stoppedEarly?.map(({ name }) => name)).toEqual(["v1"]);
	expect(JSON.stringify(each?.comparisons)).not.toContain('"v8"');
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

test("the second version judged, and it alone, its answer says to check the questions, and with which reasons", async () => {
	const shop = shopWith();
	await shop.start();
	const said = async (name: string, reply: string) =>
		(await shop.judged(typed(shop, shop.worktree(name, reply), { cases: "4" })))
			.text;
	const check = "before the next one, check the questions";
	expect(await said("a", SOON)).not.toContain(check);
	expect(await said("b", "late")).toMatch(
		/check the questions\..*\(gbench show v2\/r\d+\)/,
	);
	expect(await said("c", "it comes Monday")).not.toContain(check);
});

test("an experiment whose setup holds nothing yet leaves the start as it is", () => {
	const { records } = shopWith();
	records.experiments.add("Which plan is shorter?", {} as never);
	expect(() => Experiment.leftBehind(records)).not.toThrow();
});

test("left for another before any judge, it is as one stopped: beside the list under its number, opened on what it had; one left before is put so as the instance starts", async () => {
	const shop = shopWith();
	await shop.start();
	const gate = held(shop);
	const first = typed(shop, shop.worktree("a", SOON), { cases: "6" });
	while (!gate.out) await Bun.sleep(5);
	const second = typed(shop, shop.worktree("b", "late"), { cases: "6" });
	expect((await first).text).toStartWith("stopped, another line was typed");
	gate.release();
	expect((await shop.judged(second)).text).toStartWith("exp:1 · v2 · ");
	const namesOf = () => {
		const [each] = Overview.of(shop.records).experiments;
		return [each?.versions, each?.stoppedEarly].map((all) =>
			all?.map(({ name }) => name),
		);
	};
	expect(namesOf()).toEqual([["original", "v2"], ["v1"]]);
	// its cases, each as it was left
	expect(replaysOf(shop.records, 1, "v1")?.pairs).toHaveLength(18);
	expect(
		Overview.of(shop.records).experiments[0]?.stoppedEarly?.[0]?.stands,
	).toHaveLength(
		Overview.of(shop.records).experiments[0]?.everyCase.length ?? 0,
	);
	// as an older bench left it
	const { setup } = shop.records.experiments.get(1) as ExperimentRecord;
	const { stopped = {}, numbered: _, ...older } = setup;
	shop.records.experiments.setup(1, {
		...older,
		versions: ["original", "v1", "v2"],
		asked: { ...older.asked, ...stopped },
	});
	expect(namesOf()).toEqual([["original", "v1", "v2"], undefined]);
	Experiment.leftBehind(shop.records);
	expect(namesOf()).toEqual([["original", "v2"], ["v1"]]);
	// the newest one waits to be picked up
	Experiment.leftBehind(shop.records);
	expect(namesOf()).toEqual([["original", "v2"], ["v1"]]);
	// picked up again, under its number
	const again = await shop.judged(typed(shop, "v1", { cases: "6" }));
	expect(again.text).toStartWith("exp:1 · v1 · ");
	expect(namesOf()[1]).toBeUndefined();
});
