// The wave plan (sequential testing §2.3): the worked conversations in pick order, wave 1 a third (at least 3), the rest
// in at most two even waves; wave 0 each conversation's first case, once.
import { expect, test } from "bun:test";
import { Cases } from "../cases";
import type { CaseRecord } from "../records";
import { shopWith } from "./shop.fixture";
import {
	type WaveConversation,
	wave0CasesOf,
	wavePlanOf,
	waveReplaysOf,
	waveSizesOf,
	workedConversationsOf,
} from "./waves";

/** §4.0's worked conversations, recorded in this order (oldest first): hotel, nurse, it, then each tag's next. */
const PROTOTYPE: WaveConversation[] = [
	["dec20-7a10", "hotel", 3],
	["dec19-0b3e", "nurse", 3],
	["today-e35c", "it", 3],
	["dec20-c4f1", "hotel", 4],
	["dec18-aa07", "nurse", 2],
	["dec19-5d22", "it", 3],
	["dec17-3e6d", "hotel", 3],
].map(([key, tag, count]) => ({
	key: key as string,
	tag: tag as string,
	cases: Array.from(
		{ length: count as number },
		(_, at) => `${key}-${"abcd"[at]}`,
	),
}));

const plain = (count: number): WaveConversation[] =>
	Array.from({ length: count }, (_, at) => ({
		key: `t${at + 1}`,
		cases: [`t${at + 1}-a`],
	}));

test("sizes: 7 → 3·2·2, 6 → 3·3, 12 → 4·4·4, 20 → 7·7·6; a remainder of 1 joins wave 1", () => {
	expect(waveSizesOf(7)).toEqual([3, 2, 2]);
	expect(waveSizesOf(6)).toEqual([3, 3]);
	expect(waveSizesOf(12)).toEqual([4, 4, 4]);
	expect(waveSizesOf(20)).toEqual([7, 7, 6]);
	expect(waveSizesOf(4)).toEqual([4]);
	expect(waveSizesOf(3)).toEqual([3]);
	expect(waveSizesOf(2)).toEqual([2]);
	expect(waveSizesOf(5)).toEqual([3, 2]);
	expect(waveSizesOf(8)).toEqual([3, 3, 2]);
	expect(waveSizesOf(0)).toEqual([]);
});

test("§4.0: 7 conversations by tag give 3·2·2 in turn, hotel, nurse, it first; 7 then 24·16·16 replays", () => {
	const plan = wavePlanOf(PROTOTYPE, { isBalanced: true });
	expect(plan.conversations).toEqual([
		["dec20-7a10", "dec19-0b3e", "today-e35c"],
		["dec20-c4f1", "dec18-aa07"],
		["dec19-5d22", "dec17-3e6d"],
	]);
	expect(wave0CasesOf(plan, PROTOTYPE)).toEqual(
		[
			"dec20-7a10",
			"dec19-0b3e",
			"today-e35c",
			"dec20-c4f1",
			"dec18-aa07",
			"dec19-5d22",
			"dec17-3e6d",
		].map((key) => `${key}-a`),
	);
	expect(waveReplaysOf(plan, PROTOTYPE, 3)).toEqual([7, 24, 16, 16]);
});

test("one per tag value first, whatever the recording order; no balance key: recording order", () => {
	const hotelsFirst = [
		...PROTOTYPE.filter(({ tag }) => tag === "hotel"),
		...PROTOTYPE.filter(({ tag }) => tag !== "hotel"),
	];
	expect(
		wavePlanOf(hotelsFirst, { isBalanced: true }).conversations[0],
	).toEqual(["dec20-7a10", "dec19-0b3e", "today-e35c"]);
	expect(wavePlanOf(hotelsFirst, { isBalanced: false }).conversations).toEqual([
		["dec20-7a10", "dec20-c4f1", "dec17-3e6d"],
		["dec19-0b3e", "today-e35c"],
		["dec18-aa07", "dec19-5d22"],
	]);
});

test("stable: the same conversations give the same plan; no conversation in two waves", () => {
	const once = wavePlanOf(plain(20), { isBalanced: false });
	expect(wavePlanOf(plain(20), { isBalanced: false })).toEqual(once);
	const keys = once.conversations.flat();
	expect(new Set(keys).size).toBe(20);
	expect(once.conversations.map((wave) => wave.length)).toEqual([7, 7, 6]);
});

const caseOf = (
	name: string,
	thread: string,
	startedAt: string,
): CaseRecord => ({
	name,
	graph: "app",
	node: "app",
	namespace: "",
	sourceRun: `run-${name}`,
	thread,
	taskId: `task-${name}`,
	step: 0,
	input: { name },
	asNode: "__start__",
	configurable: {},
	startedAt,
	calls: 1,
	added: startedAt,
});

test("worked conversations: held back excluded, oldest first, cases in recording order, the tag the first case's", () => {
	const cases = [
		caseOf("b2", "b", "2026-12-20T10:05:00.000Z"),
		caseOf("a1", "a", "2026-12-19T10:00:00.000Z"),
		caseOf("b1", "b", "2026-12-20T10:00:00.000Z"),
		caseOf("h1", "held", "2026-12-18T10:00:00.000Z"),
		caseOf("a2", "a", "2026-12-19T10:05:00.000Z"),
	];
	const tags = new Map([
		["b1", "nurse"],
		["b2", "hotel"],
		["a1", "hotel"],
	]);
	expect(
		workedConversationsOf(cases, ["b2", "a1", "b1", "a2"], (each) =>
			tags.get(each.name),
		),
	).toEqual([
		{ key: "a", tag: "hotel", cases: ["a1", "a2"] },
		{ key: "b", tag: "nurse", cases: ["b1", "b2"] },
	]);
});

test("start stores the plan in setup.waves: the worked conversations only, held back excluded", async () => {
	const shop = shopWith({ conversations: 12 });
	await shop.judged(shop.start());
	const { setup } = shop.records.experiments.get(1) ?? {};
	const keys = Cases.threadsOf(shop.records.cases.list());
	const keyOf = (name: string) => keys.get(name) ?? name;
	const worked = [...new Set((setup?.cases.tuning ?? []).map(keyOf))];
	const heldBack = new Set((setup?.cases.test ?? []).map(keyOf));
	expect(setup?.waves?.conversations.map((wave) => wave.length)).toEqual([
		3, 3,
	]);
	expect(setup?.waves?.conversations.flat().toSorted()).toEqual(
		worked.toSorted(),
	);
	expect(
		setup?.waves?.conversations.flat().filter((key) => heldBack.has(key)),
	).toEqual([]);
}, 60_000);
