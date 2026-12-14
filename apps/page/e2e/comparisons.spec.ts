import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { scenes } from "./compared-scenes";

// The versions of an experiment, what comparing them found and what was decided, as the human reads them: on a bench whose
// records tools/fill-bench wrote, the bench itself working out every number. Sends nothing: no graph, no stand-in, the key
// a placeholder and the base URL a port nothing listens on.
const root = resolve(import.meta.dirname, "../../..");
const scratch = mkdtempSync(join(tmpdir(), "gbench-e2e-compared-"));
const project = join(scratch, "research-app");
const environment = {
	...process.env,
	GBENCH_HOME: join(scratch, "home"),
	GBENCH_NO_HUB: "1",
	GBENCH_ANTHROPIC_API_KEY: "stub-not-a-key",
	GBENCH_ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
};
const bun = (cwd: string, ...args: string[]) => {
	const ran = spawnSync("bun", args, {
		cwd,
		env: environment,
		windowsHide: true,
		encoding: "utf8",
		timeout: 60_000,
	});
	expect(ran.status, ran.stdout + ran.stderr).toBe(0);
	return ran.stdout;
};
const gbench = (...args: string[]) =>
	bun(project, join(root, "apps/gbench/src/main.ts"), ...args);

test.describe.configure({ mode: "serial" });
test.use({ viewport: { width: 1440, height: 700 } });
let base = "";
test.beforeAll(() => {
	mkdirSync(project);
	const file = join(scratch, "scenes.json");
	writeFileSync(file, JSON.stringify(scenes));
	bun(root, "tools/fill-bench/fill.ts", file, project);
	base = (JSON.parse(gbench("--json")) as { data: { url: string } }).data.url;
});
test.afterAll(() => {
	gbench("--stop");
});

const openAt = async (page: Page, address: string) => {
	await page.goto(`${base}#${encodeURIComponent(address)}`);
	// beside an opened side the card may stand out of sight
	await expect(
		page.getByTestId("one-to-beat").or(page.getByTestId("lab-head")).first(),
	).toBeAttached();
};
const addressOf = (page: Page) =>
	page.evaluate(() => decodeURIComponent(location.hash.slice(1)));
const topOf = async (row: Locator) =>
	Math.round((await row.boundingBox())?.y ?? Number.NaN);
const rowOf = (page: Page, n: number) =>
	page.locator(`[data-open-key="compare:${n}"]`);

test("an experiment opens on where it stands and its comparisons, the newest first", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	await expect(page.getByTestId("experiment-state")).toHaveText("human needed");
	await expect(page.getByTestId("experiment-state")).toHaveAttribute(
		"title",
		"a decision waits for your yes",
	);
	await expect(page.getByTestId("one-to-beat")).toContainText(
		"The dates in a list",
	);
	await expect(page.getByTestId("human-decision")).toContainText(
		"What is closed said first",
	);
	const rows = page.getByTestId("comparison-row");
	await expect(rows).toHaveCount(10);
	await expect(rows.first()).toContainText("being judged");
	await expect(rows.first()).toContainText("1 of 3 judges done");
	await expect(rowOf(page, 9)).toContainText("better");
	await expect(rowOf(page, 2)).toContainText("worse");
	await expect(rowOf(page, 2).getByTestId("decision")).toContainText(
		"one date in two is lost",
	);
	await expect(rowOf(page, 4)).toContainText("not certain");
	await expect(rowOf(page, 3).getByTestId("decision")).toContainText(
		"yes, the dates in a list",
	);
});

test("a row pressed stays where it is, opened and closed, and has the focus again", async ({
	page,
}) => {
	for (const width of [1140, 1440]) {
		await page.setViewportSize({ width, height: 700 });
		await openAt(page, "exp:2");
		const row = rowOf(page, 8);
		const before = await topOf(row);
		await row.click({ position: { x: 300, y: 8 } });
		await expect(page.getByTestId("opened-comparison")).toBeVisible();
		expect(await topOf(row)).toBe(before);
		await page.keyboard.press("Escape");
		await expect(page.getByTestId("opened-comparison")).toBeHidden();
		expect(await topOf(row)).toBe(before);
		await expect(row).toBeFocused();
	}
});

test("an address opens what it names, with its row in view", async ({
	page,
}) => {
	await openAt(page, "compare:1");
	await expect(page.getByTestId("opened-comparison")).toBeVisible();
	await expect(rowOf(page, 1)).toBeInViewport({ ratio: 1 });
	await page.reload();
	await expect(rowOf(page, 1)).toBeInViewport({ ratio: 1 });
	// a version's, on the list that has its line
	await openAt(page, "exp:2/v:rome_2-2/r:1");
	await expect(page.getByTestId("opened-idea")).toBeVisible();
	await expect(page.locator(".cp-item.open")).toContainText(
		"The length limit first",
	);
	await expect(page.locator(".cp-item.open")).toBeInViewport({ ratio: 1 });
	await openAt(page, "lab:cold");
	await expect(page.getByTestId("lab-head")).toContainText("cold");
	expect(await addressOf(page)).toBe("lab:cold");
});

test("an opened comparison says what was changed between its two, and what its grades are given on", async ({
	page,
}) => {
	await openAt(page, "compare:9");
	const opened = page.getByTestId("opened-comparison");
	await expect(opened.locator(".changed")).toContainText("The dates in a list");
	await expect(opened.locator(".changed")).toContainText("the system prompt");
	await expect(opened.locator(".changed")).toContainText(
		"What is closed said first.",
	);
	await expect(opened).toContainText("24 pairs");
	await openAt(page, "exp:2");
	await page.getByTestId("rubric-button").click();
	await expect(page.locator(".cp-sheet")).toContainText("can be followed?");
	await page.keyboard.press("Escape");
	await expect(page.locator(".cp-sheet")).toBeHidden();
});

test("the pairs are read one after another, the lost ones first; Back leaves them in one press", async ({
	page,
}) => {
	await openAt(page, "compare:7");
	await page.getByRole("button", { name: "read the pairs" }).click();
	const pairs = page.getByTestId("pairs-page");
	await expect(pairs).toContainText("1 of 9");
	for (const place of [2, 3]) {
		await page.keyboard.press("ArrowRight");
		await expect(pairs).toContainText(`${place} of 9`);
	}
	await pairs.getByRole("button", { name: "15 won" }).click();
	await expect(pairs).toContainText("1 of 15");
	// the browser's own entry is written a moment after the page shows the place
	await expect.poll(() => addressOf(page)).toBe("compare:7/1");
	await page.goBack();
	await expect(pairs).toBeHidden();
	expect(await addressOf(page)).toBe("compare:7");
	// forward again, the pair is read among those that ended as it did
	await page.goForward();
	await expect(pairs).toContainText("1 of 15");
	await page.keyboard.press("Escape");
	await expect(pairs).toBeHidden();
});

test("words are looked for in the replies: which versions hold them, then which calls", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	const find = page.getByPlaceholder("Find in the replies");
	await find.fill("tram");
	await expect(page.getByTestId("found-words")).toContainText(
		"in 3 replies of 1 version",
	);
	const row = page.getByTestId("version-row");
	await expect(row).toHaveCount(1);
	await row.click();
	const call = page
		.getByTestId("idea-call")
		.filter({ has: page.getByTestId("call-found") });
	await expect(call).toHaveCount(1);
	await expect(call.getByTestId("call-found")).toContainText("in 3");
	await call.locator(".cs-head").click();
	await expect(call.getByTestId("find-mark").first()).toHaveText("tram");
	await find.fill("funicular");
	await expect(page.getByTestId("found-words")).toContainText("nothing found");
});

test("with nothing compared yet, the versions and that nobody has judged them", async ({
	page,
}) => {
	await openAt(page, "exp:1");
	await expect(page.getByTestId("one-to-beat")).toContainText(
		"where it started",
	);
	const rows = page.getByTestId("version-row");
	await expect(rows).toHaveCount(2);
	await expect(rows.first()).toContainText("The hour first");
	await expect(rows.first()).toContainText("not judged yet");
	await expect(page.getByTestId("steps-graph")).toHaveCount(0);
});
