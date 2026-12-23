// The futility rule held to its pairwise oracle, the stats review's simulation (sequential-testing #D18): never a stop
// where the full round would read better, and its search agreeing with the oracle's, look by look.
import { expect, test } from "bun:test";
import { leastCasesAt } from "@graph-bench/contracts";
import { bestLowOf, isBetterReachable, type QuestionHeld } from "./futility";
import { oracleMaxLow, seededRandom, simulateRound } from "./futility-oracle";
import { intervalOf } from "./intervals";

const heldOf = (
	judged: (number | null)[][][],
	pairsEach: number,
	spread: [number, number] | undefined,
): QuestionHeld => ({
	name: "holds-more-value",
	grader: "pairwise",
	conversations: judged.map((cases) =>
		cases.map((each) => ({
			pairs: pairsEach,
			judged: each.flatMap((p) => (p === null ? [] : [p])),
		})),
	),
	// the verdict's spread is a win rate
	...(spread && {
		spread: { low: (spread[0] + 1) / 2, high: (spread[1] + 1) / 2 },
	}),
});

test("over simulated rounds, no stop where the full round reads better, and the search finds the oracle's best low", () => {
	const random = seededRandom(12345);
	let [stops, mismatches, betterRounds] = [0, 0, 0];
	for (let run = 0; run < 600; run++) {
		const confidence = [0.95, 0.975][run % 2] as number;
		const least = leastCasesAt(confidence);
		const round = simulateRound(random, {
			tied: [0.2, 0.5, 0.8][run % 3],
			effect: [0, 0, 0.3, 0.6][run % 4],
			tau: run % 5 < 2 ? 0 : 0.3,
			confidence,
			least,
			hasSpread: run % 7 !== 0,
		});
		if (round.isBetter) betterRounds++;
		for (const look of round.looks) {
			const question = heldOf(look.judged, round.pairsEach, round.spread);
			const isReachable = isBetterReachable(question, { confidence, least });
			if (!isReachable) stops++;
			if (!isReachable && round.isBetter) mismatches++;
			// the same call as the oracle's search on the same box
			expect(isReachable).toBe(look.maxLow > -1e-9);
		}
	}
	expect(mismatches).toBe(0);
	// the rounds reach both sides
	expect(stops).toBeGreaterThan(100);
	expect(betterRounds).toBeGreaterThan(20);
}, 60_000);

test("no completion inside the box beats the best low found: random points, and the oracle's search agrees", () => {
	const random = seededRandom(777);
	for (let run = 0; run < 300; run++) {
		const confidence = [0.95, 0.975, 0.99][run % 3] as number;
		const n = 6 + (run % 6);
		const box = Array.from({ length: n }, (): [number, number] => {
			const [a, b] = [2 * random() - 1, 2 * random() - 1];
			return random() < 0.4 ? [a, a] : [Math.min(a, b), Math.max(a, b)];
		});
		const spread: [number, number] | undefined =
			random() < 0.5 ? undefined : [-0.5 * random(), 0.5 * random()];
		const reading = {
			reaches: box.map(([lo, hi]) => ({ lo, hi })),
			wider: 0.2,
			...(spread && { spread: { low: spread[0], high: spread[1] } }),
		};
		const best = bestLowOf(reading, confidence);
		expect(best).toBeCloseTo(oracleMaxLow(box, confidence, 1, spread), 6);
		for (let point = 0; point < 200; point++) {
			const x = box.map(
				([lo, hi]) =>
					lo + (hi - lo) * (random() < 0.3 ? Math.round(random()) : random()),
			);
			const { value, low } = intervalOf(x, 1, confidence, 0.2);
			if (spread && value > spread[0] && value < spread[1]) continue;
			expect(low).toBeLessThanOrEqual(best + 1e-9);
		}
	}
});
