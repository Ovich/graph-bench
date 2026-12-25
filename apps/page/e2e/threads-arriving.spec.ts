import { expect, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// An experiment whose cases wait for their run, its page left open while the app plays them: each thread is there as it is
// recorded, before any is named, on the bench's own live feed.
const LISTED = [
	"accountant-not-yet-qualified",
	"warehouse-reorganised-the-dock",
];
const OPENED = `const names = ${JSON.stringify(LISTED)};
const read = { see: "The reply says when", workOn: { graph: "support", step: "respond" }, cases: Object.fromEntries(names.map((name) => [name, { shows: "what " + name + " should show" }])), better: [], mustNotWorsen: [], mayPayFor: [], safeToReplay: ["respond"], disputed: [], by: { see: "person" } };
records.versions.put({ name: "original", ref: "HEAD", commit: "a41c9e2aaaa", worktree: process.cwd(), original: true });
records.experiments.add(read.see, { file: { path: "experiment.yaml", read }, versions: ["original"], original: "a41c9e2aaaa", rubric: { criteria: [], at: new Date().toISOString() } });`;
const ran = (graph: string, n: number, status = "success") =>
	`addRun("${graph}", "r${n}", new Date().toISOString(), { thread: "${graph}-thread-${n}", status: "${status}" });`;

test("a thread stands under the cases within two seconds of its recording, without a reload, and leaves as a case names its run", async ({
	page,
}) => {
	test.setTimeout(90_000);
	const bench = recordedBench("gbench-threads-");
	try {
		bench.seed(`${ran("other", 1)}\n${OPENED}`);
		await page.setViewportSize({ width: 1536, height: 730 });
		await page.goto(`${bench.start()}#exp:1`);
		const threads = page.locator('[data-component="UnnamedThread"]');
		const line = page.getByTestId("now-line");
		await expect(line).toContainText("no run yet");
		await expect(threads).toHaveCount(0);
		const soon = { timeout: 2_000 };
		for (const n of [1, 2, 3]) {
			const others = Array.from({ length: 10 }, (_, at) =>
				ran("other", n * 100 + at),
			);
			bench.seed(
				[ran("support", n, n === 3 ? "running" : "success"), ...others].join(
					"\n",
				),
			);
			await expect(threads).toHaveCount(n, soon);
		}
		await expect(line).toContainText("3 threads recorded", soon);
		await expect(line).toContainText("one running now");
		await expect(threads.last()).toContainText("running now");
		await expect(threads.first()).toContainText("Where is order r1?");
		bench.seed(
			`records.runs.update({ graphId: "support", name: "r3" }, { status: "success", endedAt: new Date().toISOString() });`,
		);
		await expect(threads.last()).toContainText("ended", soon);
		bench.seed(
			`records.cases.fill({ name: "${LISTED[0]}", graph: "support", node: "respond", namespace: "", sourceRun: "r1", taskId: "t", step: 1, input: {}, asNode: "__start__", configurable: {}, startedAt: new Date().toISOString(), calls: 1 });`,
		);
		await expect(threads).toHaveCount(2, soon);
		await expect(line).toContainText("1 of 2 cases has one", soon);
	} finally {
		bench.stop();
	}
});
