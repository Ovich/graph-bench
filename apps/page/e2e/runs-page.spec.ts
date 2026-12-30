import type { ActivityRow } from "@graph-bench/contracts";
import { expect, type Page, test } from "@playwright/test";
import { recordedBench } from "./recorded-bench";

// The Runs page over runs made up in a bench's own records, its reads real: which runs are listed, what another time, a
// slow or refused read, a run come in or gone show, and where an address, Back and a reload lead.
const HELD_MS = 1_500;

const hashOf = (page: Page) =>
	page.evaluate(() => decodeURIComponent(location.hash.slice(1)));
const typed = (page: Page, key: string) =>
	page.evaluate((hash) => {
		location.hash = hash;
	}, key);
const runLine = (page: Page, address: string) =>
	page.locator(`[data-run="${address}"]`);
const callLine = (page: Page, address: string) =>
	page.locator(`[data-open-key="${address}"]`);
/** Where the list is: from its top, and to its end. */
const placeOf = (page: Page) =>
	page.locator(".run-rows").evaluate((list) => ({
		top: Math.round(list.scrollTop),
		toEnd: Math.round(list.scrollHeight - list.clientHeight - list.scrollTop),
	}));
const facts = (page: Page) => page.locator('[data-component="range-facts"]');

let bench: ReturnType<typeof recordedBench> | undefined;
/** A bench with these runs in its records, and its page's address. */
function benchOver(seed: string): {
	url: string;
	seed: (code: string) => void;
} {
	bench = recordedBench("gbench-e2e-runs-");
	bench.seed(seed);
	return { url: bench.start(), seed: bench.seed };
}
test.beforeEach(({ page }) =>
	page.setViewportSize({ width: 1536, height: 730 }),
);
test.afterEach(async ({ page }) => {
	await page.unrouteAll({ behavior: "ignoreErrors" });
	bench?.stop();
	bench = undefined;
});

const TWO_DAYS = `addRun("intake", "r1", daysAgo(1, 9), { calls: 1, node: "older_node" });
addRun("intake", "r2", today(0.5), { calls: 3, node: "newer_node" });`;
/** Many enough that the list scrolls. */
const FORTY = `for (let n = 1; n <= 40; n++)
	addRun(n % 4 ? "intake" : "application", "r" + n, today(n / 41), { calls: 3, thread: "t" + Math.ceil(n / 4) + "-0aa3" });`;

test("another time shown says it reads, never the numbers or the rows of the one before", async ({
	page,
}) => {
	const { url } = benchOver(TWO_DAYS);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await expect(page.getByTestId("call-row")).toHaveCount(3);
	await expect(facts(page)).toContainText("3 model calls");

	await page.route("**/api/range/**", async (route) => {
		await new Promise((done) => setTimeout(done, HELD_MS));
		await route.continue();
	});
	await page.getByTestId("time-range").click();
	await page.getByTestId("range-yesterday").click();
	await expect(page.getByTestId("time-range")).toContainText("Yesterday");
	await expect(page.getByTestId("range-reading")).toBeVisible();
	await expect(facts(page)).toHaveCount(0);
	await expect(page.getByTestId("call-row")).toHaveCount(0);
	await expect(page.getByText("newer_node")).toHaveCount(0);
	await expect(page.getByTestId("nothing-in-range")).toHaveCount(0);

	await expect(page.getByTestId("call-row")).toHaveCount(1);
	await expect(page.getByText("older_node").first()).toBeVisible();
	await expect(facts(page)).toContainText("1 model call");
	await expect(page.getByTestId("range-reading")).toHaveCount(0);
	expect(await hashOf(page)).toBe("runs?tool=calls&when=yesterday");
});

test("T51: runs read slower than the records move still come: a move during a read asks once more, never drops it", async ({
	page,
}) => {
	const { url } = benchOver(TWO_DAYS);
	let seq = 1;
	await page.route("**/api/live", (route) =>
		route.fulfill({
			contentType: "text/event-stream",
			body: `retry: 300\ndata: {"seq":${++seq}}\n\n`,
		}),
	);
	await page.route("**/api/range/**", async (route) => {
		await new Promise((done) => setTimeout(done, HELD_MS));
		await route.continue();
	});
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await expect(page.getByTestId("call-row")).toHaveCount(3, {
		timeout: 4 * HELD_MS,
	});
});

test("reads that fail keep what was read, say why, and are made again", async ({
	page,
}) => {
	const { url, seed } = benchOver(TWO_DAYS);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await expect(page.getByTestId("call-row")).toHaveCount(3);
	let refused = 0;
	await page.route("**/api/range/**", (route) => {
		refused++;
		return route.fulfill({ status: 500, body: "records locked" });
	});
	seed('addRun("intake", "r3", today(1), { calls: 2 });');
	await expect.poll(() => refused, { timeout: 15_000 }).toBeGreaterThan(1);
	await expect(page.getByTestId("range-read-again")).toContainText(
		"records locked",
	);
	await expect(page.getByTestId("call-row")).toHaveCount(3);
	await expect(facts(page)).toContainText("3 model calls");
	await page.unroute("**/api/range/**");
	await expect(page.getByTestId("call-row")).toHaveCount(5);
	await expect(page.getByTestId("range-read-again")).toHaveCount(0);
});

// A reload lands where the address says, its view too, never on the newest act (experience-fixes#D16, v2-F14, L-5).
test("a reload keeps the time, the graphs, the call opened and the view the address names; Back and Forward go through them", async ({
	page,
}) => {
	const { url } = benchOver(FORTY);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await expect.poll(() => hashOf(page)).toBe("runs?tool=calls&when=today");
	await page.getByTestId("graphs-filter").click();
	await page.getByTestId("only-application").click();
	const kept = "runs?tool=calls&when=today&graph=application";
	await expect.poll(() => hashOf(page)).toBe(kept);
	await expect(facts(page)).toContainText("10 runs");
	await page.keyboard.press("Escape");
	await callLine(page, "application/r40/0002").click();
	const opened = "application/r40/0002?tool=calls&when=today&graph=application";
	await expect.poll(() => hashOf(page)).toBe(opened);

	await page.reload();
	await expect(page.getByTestId("call-view")).toBeVisible();
	await expect(callLine(page, "application/r40/0002")).toHaveAttribute(
		"aria-expanded",
		"true",
	);
	await expect(page.getByTestId("graphs-filter")).toContainText("application");
	await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
		"aria-selected",
		"true",
	);
	expect(await hashOf(page)).toBe(opened);

	await page.goBack();
	await expect.poll(() => hashOf(page)).toBe(kept);
	await expect(page.getByTestId("call-view")).toHaveCount(0);
	await page.goBack();
	await expect(facts(page)).toContainText("40 runs");
	await expect(page.getByTestId("graphs-filter")).toContainText("All graphs");
	await page.goForward();
	await expect(facts(page)).toContainText("10 runs");
});

test("an old link opens its run or its call in its day's list; one that names nothing is said and the page stays", async ({
	page,
}) => {
	const { url } = benchOver(`${TWO_DAYS}
addRun("application", "r9", daysAgo(1, 10), { calls: 2 });`);
	await page.goto(`${url}#application/r9/0002?tool=calls`);
	await expect(page.getByTestId("call-view")).toBeVisible();
	await expect(page.getByTestId("call-view")).toContainText("question 2 of r9");
	await expect(runLine(page, "intake/r1")).toBeVisible();
	await expect(runLine(page, "application/r9")).toBeVisible();
	await expect(facts(page)).toContainText("2 runs");
	await expect(page.getByTestId("address-bar")).toContainText(
		"application/r9/0002",
	);

	await typed(page, "application/r77");
	await expect(page.getByTestId("address-problem")).toContainText("r77");
	await expect(page.getByTestId("call-view")).toBeVisible();
	await expect(facts(page)).toContainText("2 runs");
});

test("runs that come in: the end in view stays in view; read further up, nothing moves and what is new is offered", async ({
	page,
}) => {
	const { url, seed } = benchOver(FORTY);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await expect(runLine(page, "application/r40")).toBeVisible();
	expect((await placeOf(page)).toEnd).toBe(0);
	seed('addRun("intake", "r41", today(1), { calls: 2 });');
	await expect(runLine(page, "intake/r41")).toBeVisible();
	await expect.poll(async () => (await placeOf(page)).toEnd).toBe(0);
	await expect(page.getByTestId("new-runs")).toHaveCount(0);

	await page.locator(".run-rows").evaluate((list) => {
		list.scrollTop -= 1500;
	});
	const { top } = await placeOf(page);
	const inSight = () =>
		page
			.getByTestId("run-divider")
			.evaluateAll((lines) =>
				lines.map((line) => [
					line.getAttribute("data-run"),
					Math.round(line.getBoundingClientRect().top),
				]),
			);
	await page.waitForTimeout(300);
	const before = await inSight();
	seed(`addRun("intake", "r42", today(1), { calls: 2 });
addRun("intake", "r43", today(1), { calls: 2 });`);
	await expect(page.getByTestId("new-runs")).toContainText("2 new runs");
	await expect(facts(page)).toContainText("43 runs");
	expect((await placeOf(page)).top).toBe(top);
	expect(await inSight()).toEqual(before);

	// runs of earlier, kept while the bench was down: in their place in time, above, what is read not moved
	seed(`addRun("late", "r1", today(0.001), { calls: 3 });
addRun("late", "r2", today(0.002), { calls: 3 });`);
	await expect(facts(page)).toContainText("45 runs");
	await page.waitForTimeout(300);
	expect(await inSight()).toEqual(before);

	await page.getByTestId("new-runs").click();
	await expect(runLine(page, "intake/r43")).toBeVisible();
	await expect(page.getByTestId("new-runs")).toHaveCount(0);
	expect((await placeOf(page)).toEnd).toBe(0);
	await page.locator(".run-rows").evaluate((list) => {
		list.scrollTop = 0;
	});
	await expect(page.getByTestId("run-divider").first()).toHaveAttribute(
		"data-run",
		"late/r1",
	);
});

test("runs of any length in view are drawn on one scale: a call as long is as wide, and ends under its time", async ({
	page,
}) => {
	const { url } = benchOver(
		'addRun("intake", "r1", today(0.4), { calls: 1 }); addRun("intake", "r2", today(0.6), { calls: 8 });',
	);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await expect(page.getByTestId("call-row")).toHaveCount(9);
	const endAndWidth = (run: string, call: string) =>
		page
			.locator(`[data-open-key="intake/${run}/${call}"] .callbar`)
			.evaluate((bar) => {
				const { right, width } = bar.getBoundingClientRect();
				return { right: Math.round(right), width: Math.round(width) };
			});
	const short = await endAndWidth("r1", "0001");
	expect(short.width).toBeGreaterThan(20);
	expect(await endAndWidth("r2", "0001")).toEqual(short);
	const tick = page.locator(".clock-axis i", { hasText: "5 s" });
	const { x } = (await tick.boundingBox()) as { x: number };
	expect(
		Math.abs((await endAndWidth("r2", "0005")).right - x),
	).toBeLessThanOrEqual(6);
	await expect(page.locator(".clock-axis")).toContainText("the run's start");
	// a run alone has its own whole clock, and none over the list while it fits
	await page.getByPlaceholder("Filter calls").fill("r2");
	await expect(page.locator(".clock-axis")).toContainText("8 s run");
	await expect(page.getByTestId("run-strip")).toHaveCount(0);
});

test("runs hidden by a filter and shown again are not new", async ({
	page,
}) => {
	const { url } = benchOver(FORTY);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	const filter = page.getByPlaceholder("Filter calls");
	await expect(runLine(page, "application/r40")).toBeVisible();
	await filter.fill("nothing has this");
	await expect(page.getByTestId("calls-no-match")).toBeVisible();
	await filter.fill("");
	await expect(page.getByTestId("call-row").first()).toBeVisible();
	await page.locator(".run-rows").evaluate((list) => {
		list.scrollTop = 0;
	});
	await expect(runLine(page, "intake/r1")).toBeVisible();
	await expect(page.getByTestId("new-runs")).toHaveCount(0);
});

test("a filter reads the earlier parts by itself, to the start of the range, and only then says that nothing matches", async ({
	page,
}) => {
	test.setTimeout(90_000);
	// over 3,000 rows: they come in parts; one node is in the oldest run alone
	const { url } =
		benchOver(`addRun("intake", "r1", daysAgo(5, 9), { calls: 2, node: "oldest_node", status: "error" });
for (let n = 2; n <= 170; n++) addRun("intake", "r" + n, new Date(Date.parse(daysAgo(4, 10)) + n * 60_000).toISOString(), { calls: 40 });`);
	const parts: string[] = [];
	page.on("request", (request) => {
		if (request.url().includes("before=")) parts.push(request.url());
	});
	await page.goto(`${url}#runs?tool=calls&when=everything`);
	await expect(page.getByTestId("call-row").first()).toBeVisible();
	await page.waitForTimeout(1_000);
	// nothing is read before it is asked for
	expect(parts).toHaveLength(0);
	// the one that failed is in none read yet: pressed, its count reads on to it
	await page.getByTestId("range-failed").click();
	await expect(page.getByTestId("run-pane")).toContainText("order r1?");
	await page.goto(`${url}#runs?tool=calls&when=everything`);
	await page.reload();
	await expect(page.getByTestId("call-row").first()).toBeVisible();
	parts.length = 0;
	const filter = page.getByPlaceholder("Filter calls");
	await filter.fill("oldest_node");
	await expect(callLine(page, "intake/r1/0001")).toBeVisible();
	await expect(page.getByTestId("filter-count")).toHaveText(/^2 of 6,762$/);
	expect(parts.length).toBeGreaterThan(1);
	await filter.fill("no node of this name");
	await expect(page.getByTestId("calls-no-match")).toBeVisible();

	// the parts held back: how far it is, never that nothing matches; the filter cleared, no more is read
	await page.route("**/api/range/calls*before=*", async (route) => {
		await new Promise((done) => setTimeout(done, HELD_MS));
		await route.continue().catch(() => undefined);
	});
	// the filter typed is in the address: gone from it before the page is loaded again
	await filter.fill("");
	await expect(page).not.toHaveURL(/filter=/);
	await page.reload();
	await expect(page.getByTestId("call-row").first()).toBeVisible();
	parts.length = 0;
	await filter.fill("oldest_node");
	await expect(page.getByTestId("filter-count")).toContainText(
		/^0 in the newest [\d,]+ of 6,762$/,
	);
	await expect(page.getByTestId("earlier-runs")).toBeVisible();
	await expect(page.getByTestId("calls-no-match")).toHaveCount(0);
	await filter.fill("");
	await page.waitForTimeout(2 * HELD_MS);
	expect(parts).toHaveLength(1);
});

test("a run going: its time so far, its calls as they come, then how it ended, in its place", async ({
	page,
}) => {
	const { url, seed } = benchOver(`${TWO_DAYS}
addRun("intake", "r3", today(1), { calls: 1, status: "running" });`);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	const line = runLine(page, "intake/r3");
	await expect(line).toContainText("running");
	await expect(line).toContainText("so far");
	seed(
		`records.runs.update({ graphId: "intake", name: "r3" }, { status: "error", error: "RateLimitError: 429, try again later\\n at send", endedAt: new Date().toISOString() });`,
	);
	await expect(line).toContainText("failed");
	await expect(line).toContainText("RateLimitError: 429, try again later");
	await expect(line).not.toContainText("so far");
	await expect(facts(page)).toContainText("1 failed");
});

test("a run's line opens it: how it went, its input, its output; the arrows go from line to line, Esc closes it where it was", async ({
	page,
}) => {
	const { url } = benchOver(`${TWO_DAYS}
addRun("intake", "r3", today(0.9), { calls: 1, status: "interrupted" });`);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await runLine(page, "intake/r2").getByRole("button").first().click();
	const pane = page.getByTestId("run-pane");
	await expect(pane).toContainText("Where is order r2?");
	await expect(pane).toContainText("On its way.");
	expect(await hashOf(page)).toContain("intake/r2?tool=calls");
	await page.reload();
	await expect(pane).toContainText("Where is order r2?");
	await page.keyboard.press("Escape");
	await expect(pane).toHaveCount(0);

	// one that waits on a person is no failure, and what it asks is there
	await expect(runLine(page, "intake/r3")).toContainText(
		"waiting for an answer",
	);
	await expect(facts(page)).toContainText("1 waiting");
	await expect(facts(page)).not.toContainText("failed");
	await runLine(page, "intake/r3").getByRole("button").first().click();
	await expect(pane).toContainText("Refund order 17?");
	await expect(pane).toContainText("none yet: it waits for an answer");
});

test("the page opens on the last ten minutes; nothing in them is said, the newest day with runs offered, gone to on a press alone; a run come in shows by itself", async ({
	page,
}) => {
	const { url, seed } = benchOver(`addRun("intake", "r1", daysAgo(3, 9));
addRun("intake", "r2", daysAgo(3, 10));`);
	await page.goto(url);
	const nothing = page.getByTestId("nothing-in-range");
	await expect(nothing).toContainText("No run in the last 10 minutes.");
	await expect(nothing).toContainText("with 2 runs");
	expect(await hashOf(page)).toBe("runs?tool=calls&when=last-10-minutes");
	await expect(page.getByTestId("call-row")).toHaveCount(0);
	await page.getByTestId("show-newest-day").click();
	await expect(page.getByTestId("call-row")).toHaveCount(2);
	await page.goBack();
	await expect(nothing).toBeVisible();
	seed('addRun("intake", "r3", new Date().toISOString());');
	await expect(page.getByTestId("call-row")).toHaveCount(1);
});

const AGO =
	"const ago = (minutes) => new Date(Date.now() - minutes * 60_000).toISOString();";

test("the last minutes by steps: nothing in ten, as many as reach the last run on one press; more and fewer beside them, kept for the next time", async ({
	page,
}) => {
	const { url } = benchOver(`${AGO}
addRun("intake", "r1", ago(42));
addRun("intake", "r2", ago(12));`);
	await page.goto(url);
	await expect(page.getByTestId("nothing-in-range")).toContainText(
		/The last one began (12|13) minutes ago\./,
	);
	await page.getByTestId("show-last-run").click();
	const time = page.getByTestId("time-range");
	const [fewer, more] = [
		page.getByTestId("minutes-fewer"),
		page.getByTestId("minutes-more"),
	];
	await expect(time).toContainText("Last 15 minutes");
	await expect(page.getByTestId("call-row")).toHaveCount(1);
	const at = await more.boundingBox();
	await more.click();
	await expect(time).toContainText("Last 30 minutes");
	await more.click();
	await expect(time).toContainText("Last hour");
	await expect(more).toBeDisabled();
	await expect(page.getByTestId("call-row")).toHaveCount(2);
	expect(await more.boundingBox()).toEqual(at);
	await fewer.click();
	await expect(time).toContainText("Last 30 minutes");
	await expect(page.getByTestId("call-row")).toHaveCount(1);
	await page.goto("about:blank");
	await page.goto(url);
	await expect(time).toContainText("Last 30 minutes");
	for (let press = 0; press < 3; press++) await fewer.click();
	await expect(time).toContainText("Last 5 minutes");
	await expect(fewer).toBeDisabled();
	expect(await more.boundingBox()).toEqual(at);
});

test("the last minutes go on: a run opened stays while it is read, whatever time passes, and goes once closed", async ({
	page,
}) => {
	const { url } = benchOver(`${AGO}
addRun("intake", "r1", ago(2));`);
	await page.clock.install();
	await page.goto(url);
	await callLine(page, "intake/r1/0001").click();
	await expect(page.getByTestId("call-view")).toBeVisible();
	await page.clock.fastForward("20:00");
	await page.clock.runFor(3_000);
	await expect(page.getByTestId("call-view")).toBeVisible();
	await expect(page.getByTestId("time-range")).toContainText("Last 10 minutes");
	await expect(page.getByTestId("call-row")).toHaveCount(1);
	await page.getByRole("button", { name: "close" }).click();
	await expect(page.getByTestId("call-view")).toHaveCount(0);
	await page.clock.runFor(63_000);
	await expect(page.getByTestId("nothing-in-range")).toContainText(
		"The last one began",
	);
	expect(await hashOf(page)).toBe("runs?tool=calls&when=last-10-minutes");
	if (process.env.GBENCH_SHOT)
		await page.screenshot({ path: process.env.GBENCH_SHOT });
});

test("what the text, the kinds and the graphs leave: how many of how many, and one press for all again", async ({
	page,
}) => {
	const { url } = benchOver(FORTY);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await expect(facts(page)).toContainText("120 model calls");
	await page.keyboard.press("/");
	await page.keyboard.type("retrieve");
	await expect(page.getByTestId("filter-count")).toHaveText("40 of 120");
	await expect(page.locator('[data-call="0001"]')).toHaveCount(0);
	// what is shown in figures is the time's, whatever the text leaves
	await expect(facts(page)).toContainText("120 model calls");
	await page.keyboard.press("Control+a");
	await page.keyboard.type("no such word");
	await expect(page.getByTestId("call-row")).toHaveCount(0);
	await page.getByTestId("show-all").click();
	await expect(page.getByTestId("filter-count")).toHaveCount(0);
	await expect(page.locator('[data-call="0001"]').first()).toBeVisible();

	// a run's thread, and out of it
	await runLine(page, "application/r40").getByTestId("run-thread").click();
	await expect(facts(page)).toContainText("4 runs");
	await expect(page.getByTestId("thread-chip")).toContainText("t10-0aa3");
	await page.getByTestId("thread-chip").click();
	await expect(facts(page)).toContainText("40 runs");
});

test("a call older than the last minutes, opened by its address while newer runs are listed: closed, the list is at its run", async ({
	page,
}) => {
	const { url } = benchOver(`${AGO}
for (let n = 1; n <= 40; n++) addRun("intake", "r" + n, ago(28 - n * 0.68), { calls: 3 });`);
	await page.goto(`${url}#intake/r3/0002?tool=calls`);
	await expect(page.getByTestId("call-view")).toBeVisible();
	await expect(page.getByTestId("time-range")).toContainText("Last 30 minutes");
	await expect(runLine(page, "intake/r3")).toBeInViewport();
	// past the frames the list settles in
	await page.waitForTimeout(500);
	await page.getByRole("button", { name: "close" }).click();
	await expect(page.getByTestId("call-view")).toHaveCount(0);
	await page.waitForTimeout(500);
	await expect(runLine(page, "intake/r3")).toBeInViewport();
});

for (const [time, when] of [
	["over the day", "today(n / 41)"],
	["in the last half hour", "ago(28 - n * 0.68)"],
] as const)
	test(`older runs removed, ${time}, the call of one open: said, the call closed, the runs left as they were`, async ({
		page,
	}) => {
		const { url, seed } = benchOver(`${AGO}
records.recordings.start();
for (let n = 1; n <= 4; n++) addRun("intake", "r" + n, ${when}, { calls: 3 });
for (let n = 5; n <= 40; n++) addRun("intake", "r" + n, ${when}, { calls: 3 });`);
		await page.goto(`${url}#intake/r3/0002?tool=calls`);
		await expect(page.getByTestId("call-view")).toBeVisible();
		await expect(runLine(page, "intake/r3")).toBeInViewport();
		seed(
			'records.deleteRuns([1, 2, 3, 4].map((n) => ({ graphId: "intake", name: "r" + n, runId: "" })));',
		);
		await expect(page.getByTestId("address-problem")).toContainText(
			"no run r3 in intake",
		);
		await expect(facts(page)).toContainText("36 runs");
		await expect(runLine(page, "intake/r3")).toHaveCount(0);
		await expect(page.getByTestId("call-view")).toHaveCount(0);
		await expect(runLine(page, "intake/r5")).toBeInViewport();
	});

test("a tool's row has nothing to open: no pointer, no hover, a click opens nothing; the arrows pass it, and a run's line", async ({
	page,
}) => {
	const { url } = benchOver(
		`addRun("intake", "r1", today(0.4), { calls: 1, tools: 1 });
addRun("intake", "r2", today(0.5), { calls: 1 });`,
	);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	const toolRow = page.locator('[data-testid="call-row"][data-kind="tool"]');
	await expect(toolRow).toHaveCount(1);
	await toolRow.hover();
	await expect(toolRow).toHaveCSS("cursor", "default");
	await expect(toolRow).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
	await toolRow.click();
	await expect(page.getByTestId("call-view")).toHaveCount(0);
	await callLine(page, "intake/r1/0001").focus();
	await page.keyboard.press("ArrowDown");
	await expect(toolRow).toBeFocused();
	for (let pressed = 0; pressed < 2; pressed++)
		await page.keyboard.press("ArrowDown");
	await expect(callLine(page, "intake/r2/0001")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page.getByTestId("call-view")).toContainText("question 1 of r2");
});

/** The newest act is a lab's, as after a `resend`. */
const labAct: ActivityRow = {
	seq: 2,
	at: "2099-12-05T07:57:00.000Z",
	kind: "verb",
	command: "gbench resend a",
	text: "sent",
	act: true,
	lab: "a",
};

test("a fresh page lands on the newest act, a lab's, however late Activity answers; its command opened leads to it again", async ({
	page,
}) => {
	const { url } = benchOver(TWO_DAYS);
	await page.route("**/api/activity*", async (route) => {
		await new Promise((resolve) => setTimeout(resolve, HELD_MS));
		await route.fulfill({ json: [labAct] });
	});
	await page.setViewportSize({ width: 820, height: 844 });
	await page.goto(url);
	await expect.poll(() => hashOf(page)).toBe("lab:a");
	await page.keyboard.press("g");
	await page.keyboard.press("Enter");
	await expect.poll(() => hashOf(page)).not.toBe("lab:a");
	await page.getByTestId("activity-toggle").click();
	await page
		.getByTestId("activity-rows")
		.getByRole("button")
		.filter({ hasText: "resend a" })
		.click();
	await expect(page.getByTestId("command-answer")).toContainText("sent");
	await page.getByRole("button", { name: "open lab a" }).click();
	await expect.poll(() => hashOf(page)).toBe("lab:a");
});

test("the Activity open: each command the agent typed, what it was answered under it on a press, its size, and the way to its run", async ({
	page,
	context,
}) => {
	await context.grantPermissions(["clipboard-read", "clipboard-write"]);
	const keep = (command: string, output: string, more = "") =>
		`Records.keepCommand(records.project.recordsFolder, { command: ${JSON.stringify(command)}, output: ${JSON.stringify(output)}, exit: 0, address: "gbench://shop", isAct: false, ${more} });`;
	const { url, seed } = benchOver(`${TWO_DAYS}
${keep("gbench", "graph-bench\nnext: gbench show")}
${keep("gbench shwo", "unknown verb shwo: did you mean show?\nnext: gbench show --help", "exit: 2")}
${keep("gbench show intake/r2", "intake/r2 success\n".repeat(400), 'address: "gbench://shop/intake/r2"')}`);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await page.getByTestId("activity-toggle").click();
	const commands = page.getByTestId("command");
	// the last is the test's own, which started the bench
	await expect(commands).toHaveCount(4);
	await expect(page.getByTestId("activity-last")).toHaveText(
		/^4 commands, ≈ [\d,]+ tokens read by the agent$/,
	);
	const [bare, mistyped, shown] = [0, 1, 2].map((n) => commands.nth(n));
	if (!bare || !mistyped || !shown) throw new Error("three commands");
	await expect(bare.locator(".line")).toHaveText("gbench");
	await expect(mistyped.locator(".line")).toHaveText("shwo");
	await expect(mistyped).toContainText("refused");
	await expect(shown).toContainText("≈ 1,800");

	// opened by the keyboard; the answer as the agent saw it, copied with the whole command
	await mistyped.locator(".cl").focus();
	await page.keyboard.press("Enter");
	const answer = mistyped.getByTestId("command-answer");
	await expect(answer.locator("pre")).toHaveText(
		"unknown verb shwo: did you mean show?\nnext: gbench show --help",
	);
	await answer.getByRole("button", { name: "copy" }).click();
	await expect(answer).toContainText("copied");
	expect(
		(await page.evaluate(() => navigator.clipboard.readText())).replaceAll(
			"\r",
			"",
		),
	).toBe(
		"$ gbench shwo\nunknown verb shwo: did you mean show?\nnext: gbench show --help",
	);

	// one typed since comes in, and what is opened stays open
	seed(keep("gbench show", "no experiment yet"));
	await expect(commands).toHaveCount(5);
	await expect(answer).toBeVisible();

	// a long answer read to its end keeps its command in sight, and leads to its run
	await shown.locator(".cl").click();
	await expect(shown.locator("pre")).toContainText("intake/r2 success");
	await page
		.getByTestId("activity-rows")
		.evaluate((list) => list.scrollBy(0, 2_000));
	await expect(shown.locator(".cl")).toBeInViewport();
	if (process.env.GBENCH_SHOT)
		await page.screenshot({ path: process.env.GBENCH_SHOT });
	await page
		.getByTestId("activity-rows")
		.evaluate((list) => list.scrollBy(0, -2_000));
	await shown.getByRole("button", { name: "open intake/r2" }).click();
	await expect.poll(() => hashOf(page)).toMatch(/^intake\/r2/);
});

test("an experiment's address holds no view; an address typed over another is read as at load, with Back after each", async ({
	page,
}) => {
	const { url } = benchOver(`${TWO_DAYS}
records.experiments.add("Which plan is shorter?", {});`);
	const experiment = "exp:1/setup";
	await page.goto(`${url}#${encodeURIComponent(experiment)}`);
	await expect.poll(() => hashOf(page)).toBe(experiment);

	// a run typed over the experiment: the run, in its view; Back is the experiment
	await typed(page, "intake/r2?tool=calls");
	await expect(page.getByTestId("address-bar")).toContainText("intake/r2");
	await expect(page.getByTestId("tool-tab-calls")).toHaveAttribute(
		"aria-selected",
		"true",
	);
	// the time that holds it: today, or the last minutes soon after midnight
	await expect
		.poll(() => hashOf(page))
		.toMatch(
			/^intake\/r2\?tool=calls&when=(today|last-\d+-minutes|last-hour)$/,
		);
	const run = await hashOf(page);
	await page.goBack();
	await expect.poll(() => hashOf(page)).toBe(experiment);
	await expect(page.getByTestId("address-bar")).not.toContainText("intake/r2");

	// the experiment typed over the run, with no view kept beside it; Back is the run again
	await typed(page, "intake/r2?tool=calls");
	await expect(page.getByTestId("address-bar")).toContainText("intake/r2");
	await typed(page, encodeURIComponent(experiment));
	await expect(page.getByTestId("address-bar")).not.toContainText("intake/r2");
	await expect.poll(() => hashOf(page)).toBe(experiment);
	await page.goBack();
	await expect(page.getByTestId("address-bar")).toContainText("intake/r2");
	await expect.poll(() => hashOf(page)).toBe(run);
});

test("`g` lists the graphs of the time shown, then the others; one kept, the header says whose runs they are", async ({
	page,
}) => {
	const { url } = benchOver(`addRun("settle", "r1", daysAgo(2, 9));
addRun("intake", "r2", today(0.2), { calls: 2 });
addRun("offer", "r3", today(0.4));
addRun("intake", "r4", today(0.6), { calls: 2 });`);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await expect(facts(page)).toContainText("3 runs");
	await page.keyboard.press("g");
	const menu = page.getByTestId("graphs-filter-menu");
	await expect(menu).toBeVisible();
	expect(
		await menu
			.locator('[data-testid^="filter-graph-"]')
			.evaluateAll((lines) =>
				lines.map((line) =>
					line.getAttribute("data-testid")?.replace("filter-graph-", ""),
				),
			),
	).toEqual(["intake", "offer", "settle"]);
	await page.getByTestId("only-offer").click();
	await page.keyboard.press("Escape");
	await expect(menu).toHaveCount(0);
	await expect(facts(page)).toContainText("1 run with offer");
	// where one graph is drawn, it goes to another
	await page.getByTestId("tool-tab-graph").click();
	await page.keyboard.press("g");
	await expect(page.getByTestId("graph-switcher")).toBeVisible();
});

test("the filter finds a run by its address and by its thread, with all it holds", async ({
	page,
}) => {
	const { url } = benchOver(FORTY);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	await expect(facts(page)).toContainText("120 model calls");
	await page.keyboard.press("/");
	await page.keyboard.type("intake/r39");
	await expect(page.getByTestId("call-row")).toHaveCount(3);
	await expect(page.getByTestId("run-divider")).toHaveCount(1);
	await page.keyboard.press("Control+a");
	await page.keyboard.type("t10-0aa3");
	await expect(page.getByTestId("run-divider")).toHaveCount(4);
	await expect(page.getByTestId("filter-count")).toHaveText("12 of 120");
});

test("calls that were not kept are never a zero: the line says why, the header how many runs, the cost is not known", async ({
	page,
}) => {
	const { url, seed } = benchOver(
		`addRun("intake", "r1", today(0.3), { calls: 0, startedBy: "unknown" });`,
	);
	await page.goto(`${url}#runs?tool=calls&when=today`);
	const line = runLine(page, "intake/r1");
	await expect(line).toContainText("no model call kept in its state");
	await expect(line).not.toContainText(/0 calls|\$0|unknown/);
	await expect(facts(page)).toContainText("no model call kept");
	await expect(page.getByTestId("range-cost")).toHaveText("—");
	// one that goes and has made none yet only goes
	seed(
		`addRun("intake", "r2", today(0.9), { calls: 0, status: "running" });addRun("intake", "r3", today(0.95), { calls: 2 });`,
	);
	await expect(facts(page)).toContainText("2 model calls kept · 1 run without");
	const going = runLine(page, "intake/r2");
	await expect(going).toContainText("running");
	await expect(going).not.toContainText(/model call|0 calls|\$0/);
});
