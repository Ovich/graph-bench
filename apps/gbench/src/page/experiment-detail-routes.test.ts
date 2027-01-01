// An experiment opened further, answered by the page's thread as the machinery answers it: a version judged and one only
// replayed, their pairs, the changes, the comparison and the calibration; only a label given is handed on.
import { expect, setDefaultTimeout, test } from "bun:test";
import { shopWith } from "../experiment/shop.fixture";
import {
	calibrationResponse,
	comparisonDetailResponse,
	pairDetailResponse,
	replayPairResponse,
	versionDiffResponse,
	versionReplaysResponse,
} from "./experiment-detail";
import { threadServed } from "./thread.fixture";

setDefaultTimeout(60_000);

test("a version, its pairs, its changes, its comparison and the calibration, as the machinery answers; a label given goes to it", async () => {
	const shop = shopWith();
	const { records } = shop;
	await shop.start();
	await shop.judged(
		shop.tryIt(shop.worktree("a", "Monday it comes, thank you")),
	);
	// no panel beside it: replayed, its judges still to answer
	shop.ways.wait = { pollMs: 5, takenMs: 100, answerMs: 200 };
	await shop.tryIt(shop.worktree("b", "late, sorry"));
	const { at, asked, faults } = await threadServed(undefined, shop);
	const read = async (path: string) => {
		const answer = await fetch(`${at}${path}`);
		return [answer.status, await answer.text()] as const;
	};
	const said = async (answer: Response | Promise<Response>) => {
		const its = await answer;
		return [its.status, await its.text()] as const;
	};
	const n = records.comparisons
		.of(1)
		.find(({ setup }) => setup.a === "original" && setup.b === "v1")?.n;
	const pair = records.comparisons.get(n ?? 0)?.setup.pairs[0]?.id;
	expect(pair).toBeDefined();
	const of = "/api/experiments/1";
	for (const [path, answer] of [
		[`${of}/versions/v1`, versionReplaysResponse(records, "1", "v1")],
		[`${of}/versions/v2`, versionReplaysResponse(records, "1", "v2")],
		[
			`${of}/versions/original`,
			versionReplaysResponse(records, "1", "original"),
		],
		[
			`${of}/versions/v1/pairs/${pair}`,
			replayPairResponse(records, "1", "v1", pair),
		],
		[
			`${of}/versions/v1/confirmation`,
			versionReplaysResponse(records, "1", "v1", true),
		],
		[`${of}/versions/v1/diff`, versionDiffResponse(records, "1", "v1")],
		[`${of}/calibration`, calibrationResponse(records, "1")],
		[`/api/comparisons/${n}`, comparisonDetailResponse(records, `${n}`)],
		[
			`/api/comparisons/${n}/pairs/${pair}`,
			pairDetailResponse(records, `${n}`, pair),
		],
	] as const) {
		const [status, text] = await read(path);
		expect([path, status]).toEqual([path, 200]);
		expect(text).toBe((await said(answer))[1]);
	}
	for (const path of [
		`${of}/versions/v9`,
		"/api/experiments/9/calibration",
		"/api/comparisons/99",
	])
		expect([path, (await read(path))[0]]).toEqual([path, 404]);
	expect([asked, faults]).toEqual([[], []]);
	await fetch(`${at}${of}/calibration`, { method: "POST", body: "{}" });
	expect(asked).toEqual([`${of}/calibration`]);
});
