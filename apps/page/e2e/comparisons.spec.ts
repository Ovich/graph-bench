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

test("a human judges blind: nothing names a side, what it found is nowhere until they finish, and giving up drops their picks", async ({
	page,
}) => {
	await openAt(page, "compare:9");
	const opened = page.getByTestId("opened-comparison");
	await expect(opened.getByTestId("compared-pair").first()).toBeVisible();
	const seen = await opened.locator(".cp-two section > div").allInnerTexts();
	const judge = page.getByTestId("judge-page");
	const left = page.getByTestId("judge-left");
	await opened.getByRole("button", { name: "judge blind" }).click();
	await expect(left).toHaveText(/8\sleft/);
	// the page alone, and no word of the two versions, of a result or of an address
	await expect(page.getByTestId("app-shell")).toHaveCount(0);
	const said = await page.locator("body").textContent();
	expect(said).not.toMatch(/compare:|against|better|worse|not certain|of 10/);
	expect(await addressOf(page)).toBe("judge:9");

	// begun, it is hidden before any pick; what was written waits, also through a reload
	await judge.getByLabel("why").fill("the hours are ri");
	await page.keyboard.press("Escape");
	await page.keyboard.press("Escape");
	await judge.getByRole("button", { name: "go on later" }).click();
	await expect(rowOf(page, 9)).toContainText(/you are judging, 8\sleft/);
	await expect(rowOf(page, 9)).not.toContainText("better");
	await expect(page.getByTestId("compared-pair")).toHaveCount(0);
	await expect(page.getByTestId("experiment-state")).toHaveAttribute(
		"title",
		"your judging is not finished",
	);
	await expect(page.getByTestId("experiments-entry")).toHaveAttribute(
		"title",
		"Experiments: human needed: your judging is not finished",
	);
	await page.reload();
	await page.getByRole("button", { name: "go on judging" }).click();

	// Escape leaves the reason and keeps it; another pair and back, it is there
	const why = judge.getByLabel("why");
	await expect(why).toHaveValue("the hours are ri");
	await why.focus();
	await page.keyboard.press("Escape");
	await expect(judge.locator("main")).toBeFocused();
	// longer than the window, a pair is read with the keys
	await page.setViewportSize({ width: 1440, height: 330 });
	const scrolled = () =>
		judge.locator("main").evaluate((main) => Math.round(main.scrollTop));
	for (const key of ["End", "PageDown", "Space", "ArrowDown"]) {
		await page.keyboard.press("Home");
		await expect.poll(scrolled).toBe(0);
		await page.keyboard.press(key);
		await expect.poll(scrolled).toBeGreaterThan(0);
	}
	await page.setViewportSize({ width: 1440, height: 700 });
	await page.keyboard.press("a");
	await expect(left).toHaveText(/7\sleft/);
	await page.keyboard.press("0");
	await expect(left).toHaveText(/6\sleft/);
	await page.keyboard.press("ArrowLeft");
	await page.keyboard.press("ArrowLeft");
	await expect(why).toHaveValue("the hours are ri");
	// loaded again, the picks are the bench's
	await page.reload();
	await expect(left).toHaveText(/6\sleft/);

	// a bench that is silent keeps nothing, and that is said
	await page.route("**/picks", (route) => route.abort());
	await page.keyboard.press("b");
	await expect(judge.getByRole("status")).toContainText(
		"not kept: the bench does not answer",
	);
	await page.unroute("**/picks");

	// another tab picks the next pair: this one says so, and shows that pick
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("ArrowRight");
	const second = await page.context().newPage();
	await second.goto(page.url());
	await expect(second.getByTestId("judge-left")).toHaveText(/6\sleft/);
	await second.keyboard.press("b");
	await expect(second.getByTestId("judge-left")).toHaveText(/5\sleft/);
	await expect(left).toHaveText(/5\sleft/);
	await expect(judge.getByRole("status")).toContainText("in another tab");
	await expect(judge.getByRole("button", { name: "b B" })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await second.close();

	// stopped: how it ended stands nowhere
	await page.keyboard.press("Escape");
	await judge.getByRole("button", { name: "go on later" }).click();
	await expect(page.getByTestId("still-judging")).toContainText(/5\sleft/);
	await expect(rowOf(page, 9)).toContainText(/you are judging, 5\sleft/);
	await expect(rowOf(page, 9)).not.toContainText("better");
	await expect(page.locator('.cp-dot[aria-label^="compare:9,"]')).toHaveCount(
		0,
	);
	const answer = await page.evaluate(async () => [
		await (await fetch("/api/comparisons/9")).text(),
		await (await fetch("/api/experiments/exp:2/comparisons")).text(),
	]);
	expect(JSON.parse(answer[0] as string).numbers).toBeUndefined();
	expect(answer[1]).not.toContain("what is shut no longer ruins an afternoon");

	// given up: all of it again, and no pick counted
	await page.getByRole("button", { name: "give up, drop my picks" }).click();
	await expect(rowOf(page, 9)).toContainText("better");
	await opened.getByRole("button", { name: "judge blind" }).click();
	await expect(left).toHaveText(/8\sleft/);
	const asked: string[] = [];
	for (let at = 7; at >= 0; at--) {
		asked.push(
			...(await judge.locator(".cp-two section > div").allInnerTexts()),
		);
		await page.keyboard.press("b");
		await expect(left).toHaveText(
			at ? new RegExp(`${at}\\sleft`) : "all judged: finish to see the result",
		);
	}
	// a pair they had opened is not asked
	expect(asked.filter((text) => seen.includes(text))).toEqual([]);
	await judge
		.getByRole("button", { name: "finish, show the versions" })
		.click();
	await expect(rowOf(page, 9)).toContainText("and human");
	// beside the judges, never in their share
	await expect(opened.getByTestId("human-found")).toContainText(
		"a human judged 8 of them",
	);
	// every pair was lost or won by the judges, and "b" was their answer to each: they differ on some
	await opened.getByRole("button", { name: "read the pairs" }).click();
	await page.getByRole("button", { name: /human differs/ }).click();
	// the judges' pick and theirs beside each other, in sight
	await expect(page.getByTestId("human-said")).toContainText(
		/as the judges on \d of 8/,
	);
	await expect(page.getByTestId("human-pick")).toContainText("you: ");
	await page.keyboard.press("Escape");
	await expect(opened).toContainText("24 pairs");
	await expect(opened.getByRole("button", { name: "judge blind" })).toHaveCount(
		0,
	);
});

test("a rubric changed by the human, then a change the agent proposes: old beside new, whose it was, and why", async ({
	page,
}) => {
	const rubricOf = (name: string, asks: string) => {
		const file = join(scratch, `${name}.json`);
		writeFileSync(
			file,
			JSON.stringify([
				{ name: "dates kept", asks: "dates kept?" },
				{ name, asks },
			]),
		);
		return file;
	};
	gbench(
		"experiment",
		"--rubric",
		rubricOf("can be followed", "with luggage too?"),
		"--agreed",
		"nobody travels without a suitcase",
	);
	gbench(
		"experiment",
		"--rubric",
		rubricOf("no hard climb", "is every climb said?"),
		"--why",
		"two plans in ten lead up the hill",
	);
	await openAt(page, "exp:2");
	await page.getByTestId("rubric-button").click();
	const sheet = page.getByTestId("rubric-sheet");
	// it opens on the one in force, not on the one that waits
	await expect(sheet.getByTestId("rubric-change")).toContainText(
		"changed by human: nobody travels without a suitcase",
	);
	const reworded = sheet.getByRole("row").filter({ hasText: "reworded" });
	await expect(reworded).toContainText("can be followed?");
	await expect(reworded).toContainText("with luggage too?");
	await sheet.getByRole("button", { name: "proposed" }).click();
	await expect(sheet.getByTestId("rubric-change")).toContainText(
		"proposed by agent: two plans in ten lead up the hill",
	);
	await expect(sheet).toContainText("Until then rubric 2 holds.");
	await expect(
		sheet.getByRole("row").filter({ hasText: "added" }),
	).toContainText("is every climb said?");
	await expect(
		sheet.getByRole("row").filter({ hasText: "dropped" }),
	).toContainText("with luggage too?");
	// beside an opened comparison it is no wider than its list
	await page.keyboard.press("Escape");
	await rowOf(page, 4).click({ position: { x: 300, y: 8 } });
	await page.getByTestId("rubric-button").click();
	const list = await page.locator(".cp").boundingBox();
	const box = await sheet.boundingBox();
	expect(box?.x ?? 0).toBeGreaterThanOrEqual(list?.x ?? 0);
});
