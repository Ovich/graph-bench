// The prototype's (doc 1370) one model and its variants A–E and v1, as the facts of a round its records give
// (sequential-testing §4.0): 7 worked conversations in pick order, 21 cases, 3 replays a case, 8 judgments a pair, a replay
// $0.0022, on Wed 23 Dec. Each wave's `main` holds, of each of its conversations judged whole, its value on the main
// question (the mean of its cases' pair values, −1 to 1; wave 0 its one pair's): what the tallies count as won (> 0). The
// values follow compare/futility.test.ts's per-pair SHOP values where a variant is there, else are chosen to give §4.0's
// tallies (sequential-testing #D19).
import type { RoundFacts, WaveMeasured } from "./round-view";
import type { WaveConversation } from "./waves";

export const REPLAY_DOLLARS = 0.0022;

const casesOf = (key: string, count: number) =>
	Array.from({ length: count }, (_, at) => `${key}-${"abcd"[at]}`);

const conversation = (
	key: string,
	tag: string,
	count: number,
): WaveConversation => ({ key, cases: casesOf(key, count), tag });

/** The worked conversations, oldest first is not needed: the plan says the order. */
export const CONVERSATIONS: WaveConversation[] = [
	conversation("dec20-7a10", "hotel", 3),
	conversation("dec19-0b3e", "nurse", 3),
	conversation("today-e35c", "it", 3),
	conversation("dec20-c4f1", "hotel", 4),
	conversation("dec18-aa07", "nurse", 2),
	conversation("dec19-5d22", "it", 3),
	conversation("dec17-3e6d", "hotel", 3),
];

/** Waves 1–3, as `setup.waves` holds them. */
export const PLAN = [
	["dec20-7a10", "dec19-0b3e", "today-e35c"],
	["dec20-c4f1", "dec18-aa07"],
	["dec19-5d22", "dec17-3e6d"],
];

const KEYS = PLAN.flat();

const at = (clock: string) => `2026-12-23T${clock}:00.000Z`;

/** Wave 0's main values, by conversation in pick order. */
const quickLook = (values: number[]): Record<string, number> =>
	Object.fromEntries(KEYS.map((key, i) => [key, values[i] ?? 0]));

const onWave = (wave: number, values: number[]): Record<string, number> =>
	Object.fromEntries(
		(PLAN[wave - 1] ?? []).map((key, i) => [key, values[i] ?? 0]),
	);

/** A wave all replayed then judged, between these clocks. */
function judged(
	replays: number,
	judgments: number,
	[replayFrom, replayTo, judgeFrom, judgeTo]: [string, string, string, string],
	main: Record<string, number>,
): WaveMeasured {
	return {
		replays: {
			done: replays,
			startedAt: at(replayFrom),
			endedAt: at(replayTo),
		},
		judgments: {
			done: judgments,
			startedAt: at(judgeFrom),
			endedAt: at(judgeTo),
		},
		main,
		dollars: replays * REPLAY_DOLLARS,
	};
}

const facts = (
	more: Pick<RoundFacts, "record" | "measured"> &
		Partial<Pick<RoundFacts, "isUnderway" | "mainWord">>,
): RoundFacts => ({
	version: "v2",
	conversations: CONVERSATIONS,
	plan: PLAN,
	replaysPerCase: 3,
	judgmentsPerPair: 8,
	isUnderway: false,
	...more,
});

const A_WAVE0 = judged(
	7,
	56,
	["13:43", "13:45", "13:45", "13:49"],
	quickLook([1, -1, -1, -1, -1, 0, -1]),
);
const A_WAVE1 = judged(
	24,
	192,
	["13:49", "13:56", "13:56", "14:06"],
	onWave(1, [1 / 3, -1 / 3, -2 / 3]),
);
const WAVE0_WON6 = (main: number[]) =>
	judged(7, 56, ["13:43", "13:45", "13:45", "13:49"], quickLook(main));
const WAVE1_ALL = judged(
	24,
	192,
	["13:49", "13:56", "13:56", "14:06"],
	onWave(1, [0.78, 0.56, 0.67]),
);

/** A: better out of reach after wave 1, stopped for futility. */
export const A = facts({
	record: {
		wave0: [],
		tries: [{ at: at("13:41"), endedAt: at("14:06") }],
		done: [
			{ wave: 0, comparison: 2, at: at("13:49"), round: 1 },
			{ wave: 1, comparison: 3, at: at("14:06"), round: 1 },
		],
		stopped: { afterWave: 1, why: "futility", at: at("14:06") },
	},
	measured: [A_WAVE0, A_WAVE1],
});

/** B: wave 2 judging, 9 of its 16 pairs judged, now 14:16. */
export const B_NOW = Date.parse(at("14:16"));
export const B = facts({
	isUnderway: true,
	record: {
		wave0: [],
		tries: [{ at: at("13:41") }],
		done: [
			{ wave: 0, comparison: 2, at: at("13:49"), round: 1 },
			{ wave: 1, comparison: 3, at: at("14:06"), round: 1 },
		],
	},
	measured: [
		WAVE0_WON6([1, 1, 1, 1, 1, -1, 1]),
		WAVE1_ALL,
		{
			replays: { done: 16, startedAt: at("14:06"), endedAt: at("14:10") },
			judgments: { done: 72, startedAt: at("14:10") },
			main: {},
			dollars: 16 * REPLAY_DOLLARS,
		},
	],
});

const WAVE2 = (main: number[]) =>
	judged(16, 128, ["14:06", "14:10", "14:10", "14:20"], onWave(2, main));
const WAVE3 = (main: number[]) =>
	judged(16, 128, ["14:20", "14:24", "14:24", "14:32"], onWave(3, main));
const WHOLE_DONE = [0, 1, 2, 3].map((wave) => ({
	wave,
	comparison: wave + 2,
	at: at(["13:49", "14:06", "14:20", "14:32"][wave] ?? ""),
	round: 1,
}));

/** C: complete, better. */
export const C = facts({
	mainWord: "better",
	record: {
		wave0: [],
		tries: [{ at: at("13:41"), endedAt: at("14:32") }],
		done: WHOLE_DONE,
	},
	measured: [
		WAVE0_WON6([1, 1, 1, 1, 1, 1, -1]),
		WAVE1_ALL,
		WAVE2([0.92, 0.83]),
		WAVE3([0.89, -0.11]),
	],
});

/** D: `--full`, worse; better out of reach after wave 1, the round going on. */
export const D = facts({
	mainWord: "worse",
	record: {
		wave0: [],
		tries: [{ at: at("13:41"), endedAt: at("14:32"), full: true }],
		done: WHOLE_DONE,
		outOfReachAfter: 1,
	},
	measured: [A_WAVE0, A_WAVE1, WAVE2([-1, -1]), WAVE3([-0.89, -1])],
});

/** E: the quick look alone (`--quick`). */
export const E = facts({
	record: {
		wave0: [],
		tries: [{ at: at("13:41"), endedAt: at("13:49"), quick: true }],
		done: [{ wave: 0, comparison: 2, at: at("13:49"), round: 1 }],
	},
	measured: [WAVE0_WON6([1, 1, -1, 1, 1, 0, 1])],
});

/** v1: better out of reach after wave 2, stopped for futility, an hour before v2. */
export const V1: RoundFacts = {
	...facts({
		record: {
			wave0: [],
			tries: [{ at: at("12:31"), endedAt: at("13:10") }],
			done: [
				{ wave: 0, comparison: 1, at: at("12:44"), round: 1 },
				{ wave: 1, comparison: 2, at: at("12:56"), round: 1 },
				{ wave: 2, comparison: 3, at: at("13:10"), round: 1 },
			],
			stopped: { afterWave: 2, why: "futility", at: at("13:10") },
		},
		measured: [
			judged(
				7,
				56,
				["12:39", "12:41", "12:41", "12:44"],
				quickLook([1, 1, 0, -1, -1, 0, -1]),
			),
			judged(
				24,
				192,
				["12:44", "12:46", "12:46", "12:56"],
				onWave(1, [0.56, -0.44, 0.11]),
			),
			judged(
				16,
				128,
				["12:56", "13:00", "13:00", "13:10"],
				onWave(2, [-0.5, -1]),
			),
		],
	}),
	version: "v1",
};
