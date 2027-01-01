// What a page's reading works out without writing is kept by the bench (page-apart, section 5): an ended run's dollars once
// its captures are settled, and a sample's cost once its model has a price.
import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Records } from "../records";
import { startKeepingDollars } from ".";
import { settledRunsUnkept } from "./reading";

const stops: (() => void)[] = [];
afterEach(() => {
	for (const stop of stops.splice(0).reverse()) stop();
});

const MINUTE = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

function benchWith(runs: { name: string; endedAt: string }[]) {
	const folder = mkdtempSync(join(tmpdir(), "gbench-kept-dollars-"));
	const records = Records.open(folder, {
		home: join(folder, "home"),
		clock: () => new Date(),
	});
	stops.push(() => records.close());
	for (const { name, endedAt } of runs)
		records.runs.create({
			graphId: "shop",
			name,
			threadId: "t",
			runId: name,
			startedBy: "graph-bench",
			byBench: true,
			worktree: folder,
			commit: "",
			status: "success",
			startedAt: endedAt,
			endedAt,
		});
	const since = ago(24 * 60 * MINUTE);
	return {
		folder,
		records,
		unkept: () => settledRunsUnkept(records, since).runs.map((r) => r.runId),
	};
}

async function until(isSo: () => boolean) {
	for (let tries = 0; tries < 100 && !isSo(); tries++) await Bun.sleep(20);
	expect(isSo()).toBe(true);
}

test("an ended run's dollars are kept once its captures are settled, and again when the prices change", async () => {
	const { folder, records, unkept } = benchWith([
		{ name: "settled", endedAt: ago(10 * MINUTE) },
		{ name: "just-ended", endedAt: ago(1_000) },
	]);
	expect(unkept()).toEqual(["settled"]);
	const keeping = startKeepingDollars(records, 20);
	stops.push(keeping.stop);
	await until(() => unkept().length === 0);
	keeping.stop();
	const prices = {
		input: 1,
		output: 1,
		cache_read: 1,
		write_5m: 1,
		write_1h: 1,
	};
	writeFileSync(
		join(folder, "gbench.json"),
		JSON.stringify({ prices: { "a-model": prices } }),
	);
	expect(unkept()).toEqual(["settled"]);
	stops.push(startKeepingDollars(records, 20).stop);
	await until(() => unkept().length === 0);
});
