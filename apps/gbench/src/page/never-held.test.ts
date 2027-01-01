// The page's thread on heavy records (page-apart#D6): while samples come in, and at the first state and the first look at
// the experiments of a bench just started, a small request of the page waits no longer than a person lets pass.
import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeScaleRuns } from "../../../../tests/large-records/scale-runs";
import { shopWithHeavyExperiments } from "../experiment/heavy-experiments.fixture";
import { ExperimentReading } from "../experiment/reading";
import { EXPERIMENTS_KEPT } from "../experiment/reading/experiments-kept";
import type { Shop } from "../experiment/shop.fixture";
import { workSlices } from "../lib/work-slices";
import { Records, type SampleRecord } from "../records";
import { openReader } from "../records/reader";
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

test("nor does it wait for the first look at heavy experiments, at the list or at one, nor as a case they all name is written", async () => {
	const shop = await shopWithHeavyExperiments({
		experiments: 4,
		conversations: 30,
		versions: 4,
		waves: 6,
		outputSize: 4_000,
		runTextSize: 20_000,
		handedOut: 7_000,
	});
	const { records } = shop;
	const answered = async (at: string, path: string) =>
		(await fetch(`${at}/api/${path}`)).json();
	const heavy = { folder: shop.folder, records };
	const { at } = await threadServed(undefined, heavy);
	const look = async () => {
		let said: unknown;
		const waits = await smallWaitsDuring(at, async () => {
			said = await answered(at, "experiments-listed");
		});
		expectNeverHeld(waits);
		// the machinery's own reading of them, whole and at once
		expect(said).toMatchObject({
			experiments: ExperimentReading.listed(records),
		});
	};
	await look();
	const [named] = records.cases.list();
	if (!named) throw new Error("no case");
	const { added: _, ...made } = named;
	records.cases.fill(made);
	await look();

	const another = await threadServed(undefined, heavy);
	expectNeverHeld(
		await smallWaitsDuring(another.at, async () => {
			expect(await answered(another.at, "experiments/1")).toEqual(
				ExperimentReading.shown(records, 1),
			);
		}),
	);
}, 60_000);

/** The longest the thread is held while a bench just started works out the experiments, answers it and all. */
async function longestHeldAtFirst({ records, folder }: Shop): Promise<number> {
	Records.forgetMemory(records, EXPERIMENTS_KEPT);
	const reader = openReader(
		join(records.project.recordsFolder, "records.sqlite"),
		{ checkout: folder, project: folder },
	);
	if (!reader) throw new Error("no records");
	const pause = workSlices();
	let longest = 0;
	let since = performance.now();
	const held = () => {
		longest = Math.max(longest, performance.now() - since);
	};
	await ExperimentReading.readAhead(reader, async () => {
		held();
		await pause();
		since = performance.now();
	});
	const listed = reader.atOneMoment(() => ExperimentReading.listed(reader));
	held();
	reader.close();
	expect(listed).toEqual(ExperimentReading.listed(records));
	return longest;
}

test("nor does one experiment of hundreds of comparisons hold it in one piece", async () => {
	const shop = await shopWithHeavyExperiments({
		experiments: 1,
		conversations: 30,
		versions: 12,
		waves: 30,
		outputSize: 100,
		runTextSize: 2_000,
		handedOut: 7_000,
	});
	// the quieter of two: what else the machine does holds it too
	const first = await longestHeldAtFirst(shop);
	const again = await longestHeldAtFirst(shop);
	expect(Math.min(first, again)).toBeLessThan(MOST_MS.ofNinetyFive);
}, 90_000);
