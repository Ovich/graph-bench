// The page's thread on heavy records (page-apart#D6): while samples come in, and at the first state of a bench just
// started, a small request of the page waits no longer than a person lets pass.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeScaleRuns } from "../../../../tests/large-records/scale-runs";
import { Records, type SampleRecord } from "../records";
import { benchNow, threadServed } from "./thread.fixture";

const MOST_MS = { ofNinetyFive: 100, ofAny: 500 };
const SMALL_EVERY_MS = 20;
const ANSWER = "and here is all that was said of it ".repeat(150);
/** The long run of 200 calls, and 120 of twenty. */
const CALLS = 2_600;

const sampleOf = (k: number) =>
	({
		id: `exp:1/c${k % 50}/original/${k}`,
		caseName: `c${k % 50}`,
		version: "original",
		commit: "c",
		nodes: [{ node: "plan", output: { messages: [ANSWER] }, at: 0, ms: 300 }],
		sources: {},
		calls: [],
		cost: 0.001,
		cache: { read: 0, write: 0 },
		ms: 300,
	}) as unknown as SampleRecord;

/** A budget, runs of many long calls that have all just ended, samples by the thousand. */
function heavyProject() {
	const folder = mkdtempSync(join(tmpdir(), "gbench-heavy-"));
	writeFileSync(join(folder, "gbench.json"), '{"budget":{"dollars a day":50}}');
	const records = Records.open(folder, {
		home: join(folder, "home"),
		clock: () => new Date(),
	});
	writeScaleRuns(records, "http://127.0.0.1:9", CALLS);
	const endedAt = new Date().toISOString();
	for (const { graphId, name } of records.runs.heads({ limit: CALLS }))
		records.runs.update({ graphId, name }, { endedAt });
	for (let k = 0; k < 2_000; k++) records.samples.add(sampleOf(k));
	records.now.keepBench(benchNow(folder));
	return { folder, records };
}

/** What a small request waits while `work` is done, in order. */
async function smallWaitsDuring(at: string, work: () => Promise<unknown>) {
	const waits: Promise<number>[] = [];
	const timer = setInterval(() => {
		const sent = performance.now();
		waits.push(
			fetch(`${at}/api/commands/never-typed`)
				.then((answer) => answer.text())
				.then(() => performance.now() - sent),
		);
	}, SMALL_EVERY_MS);
	await work();
	clearInterval(timer);
	return (await Promise.all(waits)).toSorted((one, other) => one - other);
}

function expectNeverHeld(waits: number[]): void {
	console.log(
		waits.length,
		waits[Math.floor(waits.length * 0.95)],
		waits.at(-1),
	);
	expect(waits.length).toBeGreaterThan(5);
	expect(waits[Math.floor(waits.length * 0.95)]).toBeLessThan(
		MOST_MS.ofNinetyFive,
	);
	expect(waits.at(-1)).toBeLessThan(MOST_MS.ofAny);
}

test("a small request passes the first state of a bench just started, and the page elsewhere while samples come in", async () => {
	const { at, records } = await threadServed(undefined, heavyProject());
	const state = async () => {
		const answer = await fetch(`${at}/api/state`);
		expect(answer.status).toBe(200);
		return (await answer.json()) as { spending: { spent: { total: number } } };
	};
	expectNeverHeld(await smallWaitsDuring(at, state));
	const before = (await state()).spending.spent.total;
	const added = 30;
	expectNeverHeld(
		await smallWaitsDuring(at, async () => {
			for (let k = 0; k < added; k++) {
				records.samples.add(sampleOf(10_000 + k));
				await state();
			}
		}),
	);
	expect((await state()).spending.spent.total).toBeCloseTo(
		before + added * 0.001,
	);
}, 60_000);
