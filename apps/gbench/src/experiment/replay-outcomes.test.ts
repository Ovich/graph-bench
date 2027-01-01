// A replay is an output, a crash, or it never came back (runs-cases-waves, When something goes wrong): three failures in a
// row stop a version whatever the cause, the original's crash is a result beside a version, and what never came back isn't
// counted and is sent again by the same line.
import { expect, setDefaultTimeout, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXIT } from "@graph-bench/contracts";
import { ReplayEnded } from "../replay";
import { casesChecked } from "./cases-checked";
import { Overview } from "./reading/overview";
import { type Shop, shopWith } from "./shop.fixture";
import { Work } from "./work";
import { withReplays } from "./working";

// git runs several times a version
setDefaultTimeout(30_000);

const REPLY = "Monday it comes, thank you";
const KEY_MISSING = "TAVILY_API_KEY is not in the bench's server's environment";

const versionOfId = (id: string) => id.split("/")[2];
/** `shop`'s replays that never come back, by id. */
const losing = (
	shop: Shop,
	isLost: (id: string) => boolean,
	putRight?: string,
) => {
	shop.ways.onReplay = (id) => {
		if (isLost(id))
			throw new ReplayEnded(
				{ kind: "lost", ...(putRight ? { putRight } : {}) },
				`${id} never came back: a key is missing or refused`,
			);
	};
};

test("a version that crashes 3 times in a row stops, saying why and what to open; the cases take turns, so that is 3 of them", async () => {
	const shop = shopWith();
	await shop.start();
	const answer = await shop.tryIt(shop.worktree("a", null));
	expect(answer.exit).toBe(EXIT.failed);
	expect(answer.text).toMatch(
		/^v1 stopped, 3 replays in a row failed: exp:1\/r\d+\/v1\/1: Error: no reply.txt$/,
	);
	expect(answer.next).toEqual([
		expect.stringMatching(/^gbench show v1\/r\d+$/),
	]);
	const crashed = shop.records.experiments
		.held(1)
		.filter(({ version }) => version === "v1")
		.map(({ caseName }) => caseName);
	expect(new Set(crashed).size).toBe(crashed.length);
	expect(crashed.length).toBeGreaterThanOrEqual(3);
	// those already sent with the third come back too
	expect(crashed.length).toBeLessThan(3 + 8);
});

test("crashes and replays that never came back count in the same row; one that came back between ends it", async () => {
	const shop = shopWith();
	shop.context.notes = [];
	await shop.start();
	const folder = shop.worktree("a", REPLY);
	const v1 = (id: string) => versionOfId(id) === "v1";
	// one at a time, so that a row is the order sent
	const order: string[] = [];
	writeFileSync(
		join(shop.folder, "gbench.json"),
		JSON.stringify({
			replay: { "at once": 1, shop: { requires: ["configurable.shop"] } },
		}),
	);
	// 2 in a row, one in, then 3: a crash between two that never came back
	const fates = ["lost", "lost", "in", "lost", "crash", "lost"];
	shop.ways.crashOn = (_, version) =>
		version === "v1" && fates[order.length - 1] === "crash"
			? "Error: it broke"
			: undefined;
	losing(shop, (id) => v1(id) && fates[order.push(id) - 1] === "lost");
	const stopped = await shop.tryIt(folder);
	expect(stopped.exit).toBe(EXIT.failed);
	expect(stopped.text).toStartWith("v1 stopped, 3 replays in a row failed: ");
	expect(order).toHaveLength(6);
});

test("beside a version the original's crash is a result, sent once; tried alone, 3 in a row stop it", async () => {
	const shop = shopWith();
	await shop.start();
	shop.ways.crashOn = (_, version) =>
		version === "original" ? "Error: cut JSON" : undefined;
	const answer = await shop.judged(shop.tryIt(shop.worktree("a", REPLY)));
	expect(answer.exit).toBe(EXIT.done);
	expect(answer.text).toMatch(/better +says when \(judge\): /);
	expect(shop.sent).toHaveLength(36);
	expect(new Set(shop.sent).size).toBe(36);

	const alone = shopWith();
	await alone.start();
	alone.ways.crashOn = () => "Error: cut JSON";
	const [experiment] = alone.records.experiments.list();
	if (!experiment) throw new Error("no experiment");
	const names = shop.cases();
	casesChecked(alone.context, experiment, names);
	const replays = withReplays(alone.context, alone.ways, {
		experiment,
		versions: ["original"],
		cases: names,
		replaysOf: () => 3,
		againLine: "gbench try original",
	});
	await expect(replays).rejects.toThrow(
		/^original stopped, 3 replays in a row failed: /,
	);
});

test("what never came back isn't counted: the same line sends it again, saying first what to put right when it is a key", async () => {
	const shop = shopWith();
	shop.context.notes = [];
	await shop.start();
	const folder = shop.worktree("a", REPLY);
	losing(shop, (id) => versionOfId(id) === "v1", KEY_MISSING);
	const stopped = await shop.tryIt(folder);
	expect(stopped.exit).toBe(EXIT.failed);
	expect(stopped.text).toContain("never came back: a key is missing");
	expect(stopped.next).toEqual([KEY_MISSING, "gbench try v1 --cases 6"]);
	expect(
		shop.records.experiments.held(1).filter(({ version }) => version === "v1"),
	).toEqual([]);
	// one case's alone: the others are judged, and it is named
	losing(shop, (id) => id.includes("/r2/v1/"), KEY_MISSING);
	const judged = await shop.judged(shop.tryIt(folder));
	expect(judged.exit).toBe(EXIT.done);
	expect(shop.context.notes.at(-1)).toMatch(
		/^3 replays never came back, not counted: exp:1\/r2\/v1\/\d never came back: .*; TAVILY_API_KEY is not in .*; then gbench try v1 sends them again$/,
	);
	shop.ways.onReplay = undefined as never;
	expect((await shop.judged(shop.tryIt(folder))).exit).toBe(EXIT.done);
	expect(new Set(shop.sent).size).toBe(36);
	expect(shop.sent).toHaveLength(36);
});

test("a version is looked at once, for all its cases", async () => {
	const shop = shopWith();
	await shop.start();
	const given = shop.ways.sender;
	const looks: [string, number][] = [];
	shop.ways.sender = (records, reach) => {
		const sender = (given as NonNullable<typeof given>)(records, reach);
		return {
			...sender,
			check: (version, cases) => {
				looks.push([version, cases.length]);
				return sender.check(version, cases);
			},
		};
	};
	await shop.judged(shop.tryIt(shop.worktree("a", REPLY)));
	expect(looks).toEqual([
		["original", 6],
		["v1", 6],
	]);
});

test("D4-6: a version stopped mid-replays reads stopped while another line takes over and names no version yet, never under way with a time left", async () => {
	const shop = shopWith();
	await shop.start();
	const given = shop.ways.sender;
	let replays = 0;
	shop.ways.sender = (records, reach) => {
		const inner = given?.(records, reach) as NonNullable<
			ReturnType<NonNullable<typeof given>>
		>;
		return {
			...inner,
			replay: async (target, found, id) => {
				replays++;
				if (replays > 3)
					throw new ReplayEnded({ kind: "lost" }, `${id} never came back`);
				return inner.replay(target, found, id);
			},
		};
	};
	const stopped = await shop.tryIt(shop.worktree("work", "Monday"));
	expect(stopped.exit).toBe(1);
	const v1Words = () =>
		Overview.of(shop.records).experiments[0]?.versions.find(
			({ name }) => name === "v1",
		)?.stage?.words;
	expect(v1Words()).toMatch(/^replaying v1 · \d+ of 18 replays, stopped$/);
	// the next line, its version not named yet (being made, its server starting)
	let release = () => {};
	const taking = Work.done(
		shop.context,
		"try other",
		() =>
			new Promise((done) => {
				release = () => done({ exit: 0, text: "", next: [] } as never);
			}),
	);
	await Bun.sleep(10);
	expect(Work.isUnderway(shop.records)).toBe(true);
	expect(v1Words()).toMatch(/^replaying v1 · \d+ of 18 replays, stopped$/);
	release();
	await taking;
});

test("a version whose graph lost the step is refused; next is what it changed, never the line refused (rule 9, V1-27)", async () => {
	const shop = shopWith();
	await shop.start();
	const sender = shop.ways.sender as NonNullable<typeof shop.ways.sender>;
	const lostFrom = (gone: string) => {
		shop.ways.sender = (...reach) => {
			const its = sender(...reach);
			return {
				...its,
				check: (version, cases) => {
					if (version === gone)
						throw new ReplayEnded(
							{ kind: "refused", stepGoneFrom: gone },
							`not replayable: ${gone}'s shop has no step write; its steps: plan, send`,
						);
					return its.check(version, cases);
				},
			};
		};
	};
	const folder = shop.worktree("a", REPLY);
	lostFrom("v1");
	const refused = await shop.tryIt(folder);
	expect(refused.exit).toBe(EXIT.refused);
	expect(refused.text).toContain(
		"its steps: plan, send\nput the step back in its graph and commit, then try it again",
	);
	const shortOf = (name: string) =>
		shop.records.versions.get(name)?.commit.slice(0, 7);
	expect(refused.next).toEqual([
		`git diff ${shortOf("original")} ${shortOf("v1")}`,
	]);
	lostFrom("original");
	expect((await shop.tryIt(folder)).next).toEqual(["gbench show shop"]);
	shop.records.close();
});
