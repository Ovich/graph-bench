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
		page.getByTestId("baseline").or(page.getByTestId("lab-head")).first(),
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
	await expect(page.getByTestId("baseline")).toContainText(
		"The dates in a list",
	);
	await expect(page.getByTestId("human-decision")).toContainText(
		"What is closed said first",
	);
	const rows = page.getByTestId("comparison-row");
	await expect(rows).toHaveCount(10);
	await expect(rows.first()).toContainText("judging");
	await expect(rows.first()).toContainText(/1\/3 since \d\d:\d\d/);
	await expect(rowOf(page, 9)).toContainText("improved");
	await expect(rowOf(page, 2)).toContainText("regressed");
	await expect(rowOf(page, 2)).toContainText("v2 vs original");
	await expect(rowOf(page, 2).getByTestId("decision")).toHaveText(
		"dropped agent",
	);
	await expect(rowOf(page, 4)).toContainText("inconclusive");
	await expect(rowOf(page, 3).getByTestId("decision")).toHaveText("kept human");
	// in words on its tip: what the two are, and why it was decided
	await rowOf(page, 2).hover();
	await expect(page.getByRole("tooltip")).toContainText("No examples");
	await expect(page.getByRole("tooltip")).toContainText(
		"one date in two is lost",
	);
	// and what left the row: when, who judged and how, the win rate
	await expect(page.getByRole("tooltip")).toContainText(
		/\d\d:\d\d, 3 judges, blind/,
	);
	await expect(page.getByRole("tooltip")).toContainText(
		/win rate \d+%, 95% CI \d+–\d+; \d+ W · \d+ L · \d+ T/,
	);
	// who read a version's answers, whatever its decision rests on
	await page.getByRole("button", { name: /^Versions/ }).click();
	await expect(
		page.locator(".versions .cp-item:has(.c-did.keep) .c-judges").first(),
	).toHaveText(/^3 (judges|\+ human)$/);
	await page.getByRole("button", { name: /^Comparisons/ }).click();
	// the day once, over its first row
	await expect(page.locator(".day-line:not(.rubric)")).toHaveCount(1);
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

test("the baseline opens on why it is the one, how it came there and what was tried against it; its request is read beside the one before", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	await page.getByTestId("baseline").locator(".cp-v").click();
	const view = page.getByTestId("baseline-view");
	await expect(view).toContainText(/why\s*vs /);
	await expect(view).toContainText(/path\s*original → /);
	await expect(
		view.getByRole("link", { name: /^compare:\d+$/ }).first(),
	).toBeVisible();
	await expect(page.locator(".insp-title .cp-mark")).toHaveText("baseline");
	// its samples folded to their line, a press away
	const fold = page.getByTestId("samples-fold");
	await expect(fold).toHaveAttribute("aria-expanded", "false");
	await expect(page.getByTestId("idea-call")).toHaveCount(0);
	await fold.click();
	await expect(page.getByTestId("idea-call").first()).toBeVisible();
	// against the baseline before it by default, and the case chosen on its line
	const context = page.getByTestId("opened-idea").getByTestId("round-context");
	await expect(context.locator("> summary")).toContainText(
		/baseline before|original/,
	);
	await context.locator("> summary > b").click();
	await context.getByRole("button", { name: "whole" }).click();
	await expect(context.getByTestId("call-block").first()).toBeVisible();
	await expect(context.getByRole("button", { name: "copy" })).toBeVisible();
});

test("a comparison judged outside the bench is a row like any, said imported, its judge on hover and in the panel", async ({
	page,
}) => {
	await page.route(/\/api\/experiments\/[^/]+\/comparisons$/, async (route) => {
		const held = await (await route.fetch()).json();
		const nine = held.comparisons.find((each: { n: number }) => each.n === 9);
		Object.assign(nine, {
			kind: "imported",
			imported: { judge: "sonnet-judge-v5", blind: true },
		});
		nine.numbers.consistency = { count: 22, of: 25 };
		await route.fulfill({ json: held });
	});
	await openAt(page, "exp:2");
	const judges = rowOf(page, 9).locator(".c-judges");
	await expect(judges).toHaveText("imported");
	await expect(judges).toHaveAttribute("title", /sonnet-judge-v5/);
	await rowOf(page, 9).click();
	// its consistency in sight, where its pairs were read both ways round
	await expect(page.getByTestId("imported")).toHaveText(
		"imported · judged outside the bench · sonnet-judge-v5 · consistency 88%",
	);
	// how far to trust it names its judge, never "0 judges"
	await page.getByTestId("how-sure").locator("summary").click();
	await expect(page.getByTestId("how-sure")).toContainText(
		"sonnet-judge-v5, judged outside the bench, blind",
	);
});

test("a self-check says its win rate, near 50 being good, and its consistency, in its row and its pane", async ({
	page,
}) => {
	await page.route(/\/api\/experiments\/[^/]+\/comparisons$/, async (route) => {
		const held = await (await route.fetch()).json();
		const nine = held.comparisons.find((each: { n: number }) => each.n === 9);
		Object.assign(nine, { kind: "selfCheck", b: nine.a });
		Object.assign(nine.numbers, {
			share: { value: 0.52, low: 0.4, high: 0.64 },
			consistency: { count: 16, of: 21 },
		});
		await route.fulfill({ json: held });
	});
	await openAt(page, "exp:2");
	await expect(rowOf(page, 9)).toContainText("self-check");
	await expect(rowOf(page, 9).locator(".c-share")).toContainText("52%");
	await expect(rowOf(page, 9).locator(".c-diff")).toContainText("76%");
	await rowOf(page, 9).click();
	const verdict = page.getByTestId("verdict");
	await expect(verdict).toContainText(/win rate\s*52%/);
	await expect(verdict).toContainText(/consistency\s*76%/);
});

test("a case opened in a version's panel is a place: Back closes it; a comparison opened from the panel turns the list to it", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	await page.getByRole("button", { name: /^Versions/ }).click();
	await page.getByTestId("version-row").first().click();
	const open = page.locator(".callsec.open");
	const before = await open.count();
	await page.locator(".callsec:not(.open) .cs-head").first().click();
	await expect(open).toHaveCount(before + 1);
	await expect.poll(() => addressOf(page)).toMatch(/\/case$/);
	await page.goBack();
	await expect(open).toHaveCount(before);
	await page.getByTestId("compared").getByRole("button").first().click();
	await expect(
		page.getByRole("button", { name: /^Comparisons/ }),
	).toHaveAttribute("aria-pressed", "true");
	await expect(page.locator(".cp-item.open")).toBeInViewport();
});

test("the decision card is one target, its sentence is copied for the chat; the state leads to it", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	const card = page.getByTestId("human-decision");
	await expect(card.getByRole("button", { name: "copy" })).toHaveAttribute(
		"title",
		/copy “exp:2: keep v\d+ \(compare:\d+\)”/,
	);
	await card.locator("h3").click();
	await expect(page.getByTestId("opened-comparison")).toBeVisible();
	await expect.poll(() => addressOf(page)).toMatch(/^compare:\d+$/);
	await page.goBack();
	await expect(page.getByTestId("opened-comparison")).toBeHidden();
	await page.getByTestId("experiment-state").click();
	await expect(page.getByTestId("opened-comparison")).toBeVisible();
});

test("a typed address that is not there is said at the bar, and the page stays", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	const at = await addressOf(page);
	await page.getByTestId("address-bar").click();
	await page.getByTestId("address-input").fill("compare:999");
	await page.keyboard.press("Enter");
	await expect(page.getByTestId("address-problem")).toHaveText(
		"no comparison compare:999",
	);
	expect(await addressOf(page)).toBe(at);
	await page.getByTestId("address-input").fill("v1");
	await page.keyboard.press("Enter");
	await expect(page.getByTestId("opened-idea")).toBeVisible();
	await expect(page.locator(".cp-item.open")).toContainText("v1");
});

test("each count leads: the tallies filter the list, the versions open their tab; the title says the experiment", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	await expect(page.getByTestId("experiment-picker")).toContainText("exp:2");
	const rows = page.getByTestId("comparison-row");
	const all = await rows.count();
	const improved = page
		.locator(".cp-tally button")
		.filter({ hasText: "improved" });
	await improved.click();
	await expect(rows.first()).toContainText("improved");
	expect(await rows.count()).toBeLessThan(all);
	await improved.click();
	await expect(rows).toHaveCount(all);
	await page
		.locator(".fact")
		.filter({ hasText: "versions" })
		.getByRole("button")
		.click();
	await expect(page.getByRole("button", { name: /^Versions/ })).toHaveAttribute(
		"aria-pressed",
		"true",
	);
	await expect(page.getByTestId("nothing-compared")).toHaveCount(0);
});

test("a comparison whose judges are at work shows its pairs' samples, and nothing of how they ended", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	await page.getByTestId("comparison-row").first().click();
	const opened = page.getByTestId("opened-comparison");
	await expect(opened.getByTestId("compared-pair").first()).toBeVisible();
	await expect(opened.locator(".cp-row em").first()).toHaveText("judging");
	await expect(opened).not.toContainText(/\bwon\b|\blost\b|\btied\b/);
});

test("Enter in Find opens the first version that holds the words, on its case that does", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	const find = page.getByPlaceholder("Find in samples");
	await find.fill("tram");
	await expect(page.getByTestId("found-words")).toContainText("in 3");
	await find.press("Enter");
	const open = page.locator(".callsec.open");
	await expect(open).toHaveCount(1);
	await expect(open.getByTestId("call-found")).toContainText("tram");
});

test("a link that names nothing keeps the page where it is and says so at the bar, as a typed address does", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	await expect.poll(() => addressOf(page)).toBe("exp:2");
	await page.goto(`${base}#${encodeURIComponent("compare:999")}`);
	await expect(page.getByTestId("address-problem")).toContainText(
		"no comparison compare:999",
	);
	await expect(page.getByTestId("baseline")).toBeVisible();
	for (const [link, said] of [
		["exp:99", "no experiment exp:99"],
		["lab:nothing", "no lab nothing"],
		["compare:9/999", "no pair 999 in compare:9"],
	] as const) {
		await page.goto(`${base}#${encodeURIComponent(link)}`);
		await expect(page.getByTestId("address-problem")).toContainText(said);
		await expect(page.getByTestId("baseline")).toBeVisible();
	}
	// a version's number alone is read in the experiment shown, and the bar says which
	await page.goto(`${base}#${encodeURIComponent("v1")}`);
	await expect(page.getByTestId("address-problem")).toContainText(
		"v1 of exp:2",
	);
	await expect(page.getByTestId("opened-idea")).toBeVisible();
	// opened at one: the page lands where it would, and says why
	await page.goto("about:blank");
	await page.goto(`${base}#${encodeURIComponent("v:nothing-3")}`);
	await expect(page.getByTestId("address-problem")).toContainText(
		"no lab nothing",
	);
	await expect(page.getByTestId("app-shell")).toBeVisible();
});

test("what waits for the human wears an amber dot, and so do the places that lead to it; under reduced motion it stands still", async ({
	page,
}) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	await openAt(page, "exp:2");
	const dot = ".pulse.waits";
	await expect(page.getByTestId("human-decision").locator(dot)).toHaveCount(1);
	await expect(page.getByTestId("experiments-entry").locator(dot)).toHaveCount(
		1,
	);
	await expect(
		page.getByTestId("comparison-row").locator(`.c-did ${dot}`),
	).toHaveCount(1);
	await expect(page.locator(`[data-mark] ${dot}`)).toHaveCount(1);
	expect(
		await page
			.locator(`${dot} > i`)
			.first()
			.evaluate((ring) => getComputedStyle(ring).display),
	).toBe("none");
});

test("two samples side by side share the pane at every width and divider place, one over the other where narrow; nothing scrolls sideways", async ({
	page,
}) => {
	const long = "x".repeat(600);
	const json = JSON.stringify({
		plan: { stops: ["museum", "harbour"], notes: "n ".repeat(200) },
	});
	await page.route(/\/api\/comparisons\/9$/, async (route) => {
		const detail = await (await route.fetch()).json();
		const [first] = detail.pairs;
		first.a.text = `${long}\n${json}`;
		first.b.text = json;
		await route.fulfill({ json: detail });
	});
	await openAt(page, "compare:9");
	await expect(page.getByTestId("compared-pair").first()).toBeVisible();
	const sideways = () =>
		page.evaluate(() => {
			const side = document.querySelector(".split-side");
			return [
				(side?.scrollWidth ?? 0) - (side?.clientWidth ?? 0),
				document.documentElement.scrollWidth - innerWidth,
			];
		});
	for (const width of [1638, 1440, 1140, 1000, 900]) {
		await page.setViewportSize({ width, height: 800 });
		await expect.poll(sideways).toEqual([0, 0]);
	}
	// the divider through its range: the pane at its widest and its narrowest
	await page.setViewportSize({ width: 1440, height: 800 });
	const line = page.getByRole("separator");
	for (const to of [120, 1300]) {
		const box = await line.boundingBox();
		if (!box) throw new Error("no divider");
		await page.mouse.move(box.x + box.width / 2, box.y + 200);
		await page.mouse.down();
		await page.mouse.move(to, box.y + 200, { steps: 8 });
		await page.mouse.up();
		await expect.poll(sideways).toEqual([0, 0]);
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
	await expect(page.locator(".cp-item.open")).toContainText("v1");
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
	// one short line changed: it stands on the line itself
	const diff = opened.getByTestId("round-context");
	await expect(diff.locator("> summary")).toContainText(
		/^diff.*\+ What is closed said first\./,
	);
	await expect(opened.getByTestId("verdict")).toContainText(
		/improved\s*\+\d\.\d.*vs.*of 10.*24 W · 0 L · 0 T/,
	);
	// by criterion, and pressed, what each asks
	const table = opened.getByTestId("by-criterion");
	await expect(
		table.getByRole("row").filter({ hasText: "can be followed" }),
	).toContainText(/\d\.\d.*\d\.\d.*([+−]\d|n\.s\.)/);
	// in the list, at the rubric they are given by: the first, under all it judged
	const line = page.getByTestId("rubric-line");
	await expect(line).toHaveText(/^.rubric 12 criteria$/);
	await table.getByRole("button", { name: "rubric 1" }).click();
	await expect(line).toContainText("can be followed?");
	await expect(line).toBeInViewport();
	await expect(opened).toBeVisible();
	// how sure: one line, and opened what it is made of, each word explained
	const sure = opened.getByTestId("how-sure");
	await expect(sure.locator("summary")).toHaveText(
		/^win rate \d+% 95% CI \d+–\d+/,
	);
	await expect(sure.locator("dl")).toBeHidden();
	await sure.locator("summary").click();
	await expect(sure.locator("dl")).toContainText("24 pairs");
	await sure.getByRole("button", { name: "judges" }).focus();
	await expect(page.getByRole("tooltip")).toContainText("never learn");
	// each answer says whose it is and which call
	await expect(opened.locator(".cp-two h5").first()).toContainText(/^v\d+ /);
	await expect(opened.locator(".cp-two section").first()).toContainText(
		/call \d+ · sent \d\d:\d\d/,
	);
	await openAt(page, "exp:2");
	await page.getByRole("button", { name: /^Versions/ }).click();
	await page.getByTestId("rubric-button").click();
	await expect(line).toContainText("can be followed?");
	await expect(line).toBeInViewport();
	await line.getByRole("button", { name: "the scale" }).click();
	await expect(line.locator(".cp-scale")).toBeVisible();
	// and so from the mandate
	await line.getByRole("button", { name: /rubric 1/ }).click();
	await expect(line).not.toContainText("can be followed?");
	await page.getByTestId("experiment-mandate").locator("summary").click();
	await page
		.getByRole("button", { name: "how it changed, in the list" })
		.click();
	await expect(line).toContainText("can be followed?");
});

test("an address names a pair: it opens in the panel, with what was asked one press away; Back leaves it", async ({
	page,
}) => {
	await openAt(page, "compare:7");
	const place = page.getByTestId("pane-at");
	await expect(place).toHaveText("1 of 24");
	await openAt(page, "compare:7/1");
	const open = page.locator(".cp-pair.open");
	await expect(open).toHaveCount(1);
	// a won one: they come first then
	await expect(open.locator(".cp-row")).toContainText("won");
	await expect(open).toBeInViewport();
	await open.locator(".cp-lines").click();
	await expect(open).toContainText("A day in Rome, please.");
	await page.goBack();
	await expect(open.locator(".cp-row")).toContainText("lost");
});

test("words are looked for in the replies: which versions hold them, then which calls", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	const find = page.getByPlaceholder("Find in samples");
	await find.fill("tram");
	await expect(page.getByTestId("found-words")).toContainText(
		"in 3 samples of 1 version",
	);
	const row = page.getByTestId("version-row");
	await expect(row).toHaveCount(1);
	await row.click();
	const call = page
		.getByTestId("idea-call")
		.filter({ has: page.getByTestId("call-found") });
	await expect(call).toHaveCount(1);
	await expect(call.getByTestId("call-found")).toContainText("in 3");
	// opened from a find, the version is on the case that holds the words
	await expect(call).toHaveClass(/\bopen\b/);
	await expect(call.getByTestId("find-mark").first()).toHaveText("tram");
	await find.fill("funicular");
	await expect(page.getByTestId("found-words")).toContainText("nothing found");
});

test("with nothing compared yet, the versions and that nobody has judged them", async ({
	page,
}) => {
	await openAt(page, "exp:1");
	await expect(page.getByTestId("baseline")).toContainText("where it started");
	const rows = page.getByTestId("version-row");
	await expect(rows).toHaveCount(2);
	await expect(rows.first()).toContainText("v1");
	await expect(rows.first()).toContainText("unjudged");
	await expect(page.getByTestId("steps-graph")).toHaveCount(0);
});

test("a human calibrates, blind: nothing names a side, what it found is nowhere until they finish, and giving up drops their picks", async ({
	page,
}) => {
	await openAt(page, "compare:9");
	const opened = page.getByTestId("opened-comparison");
	await expect(opened.getByTestId("compared-pair").first()).toBeVisible();
	const seen = await opened.locator(".cp-two section > div").allInnerTexts();
	const judge = page.getByTestId("calibration-page");
	const left = page.getByTestId("calibration-left");
	await opened.getByRole("button", { name: "correct the judges" }).click();
	// nothing is drawn before they say so: the count, what stays hidden, and a way back
	await expect(judge).toContainText(/Correct the judges: \d+ pairs/);
	await expect(left).toHaveCount(0);
	await judge.getByRole("button", { name: "start" }).click();
	await expect(left).toHaveText(/18\sleft/);
	// the page alone, and no word of the two versions, of a result or of an address
	await expect(page.getByTestId("app-shell")).toHaveCount(0);
	const said = await page.locator("body").textContent();
	expect(said).not.toMatch(
		/compare:|against|better|worse|improved|regressed|inconclusive|win rate|baseline|of 10/,
	);
	expect(await addressOf(page)).toBe("calibrate:9");

	// begun, it is hidden before any pick; what was written waits, also through a reload
	await judge.getByLabel("why").fill("the hours are ri");
	await page.keyboard.press("Escape");
	await page.keyboard.press("Escape");
	await judge.getByRole("button", { name: "go on later" }).click();
	await expect(rowOf(page, 9)).toContainText("correcting · 18 left");
	await expect(rowOf(page, 9)).not.toContainText("improved");
	await expect(page.getByTestId("compared-pair")).toHaveCount(0);
	await expect(page.getByTestId("experiment-state")).toHaveAttribute(
		"title",
		"your correction of the judges is not finished",
	);
	await expect(page.getByTestId("experiments-entry")).toHaveAttribute(
		"title",
		/^Experiments: human needed: exp:\d+, your correction of the judges is not finished$/,
	);
	await page.reload();
	await page.getByRole("button", { name: "go on correcting" }).click();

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
	await page.route("**/calibration", (route) => route.abort());
	await page.keyboard.press("b");
	await expect(judge.getByRole("status")).toContainText(
		"not kept: the bench does not answer",
	);
	await page.unroute("**/calibration");

	// another tab picks the next pair: this one says so, and shows that pick
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("ArrowRight");
	const second = await page.context().newPage();
	// on a slow machine: a key pressed at the first sight of the pair is its pick
	const slowly = await page.context().newCDPSession(second);
	await slowly.send("Emulation.setCPUThrottlingRate", { rate: 20 });
	await second.goto(page.url());
	await expect(second.getByTestId("calibration-left")).toHaveText(/6\sleft/);
	await second.keyboard.press("b");
	await slowly.send("Emulation.setCPUThrottlingRate", { rate: 1 });
	await expect(second.getByTestId("calibration-left")).toHaveText(/5\sleft/);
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
	await expect(page.getByTestId("still-calibrating")).toContainText(
		"Correcting the judges · 15 of 18 left",
	);
	await expect(rowOf(page, 9)).toContainText("correcting · 15 left");
	await expect(rowOf(page, 9)).not.toContainText("improved");
	await expect(page.locator('[data-mark="9"] span')).toHaveCount(0);
	const answer = await page.evaluate(async () => [
		await (await fetch("/api/comparisons/9")).text(),
		await (await fetch("/api/experiments/exp:2/comparisons")).text(),
	]);
	expect(JSON.parse(answer[0] as string).numbers).toBeUndefined();
	expect(answer[1]).not.toContain("what is shut no longer ruins an afternoon");

	// given up: all of it again, and no pick counted
	// asked in place, never in a dialog
	await page.getByRole("button", { name: "give up, drop my picks" }).click();
	await expect(page.getByTestId("still-calibrating")).toContainText(
		"drop 3 picks?",
	);
	await page
		.getByTestId("still-calibrating")
		.getByRole("button", { name: "yes" })
		.click();
	await expect(rowOf(page, 9)).toContainText("improved");
	await opened.getByRole("button", { name: "correct the judges" }).click();
	await judge.getByRole("button", { name: "start" }).click();
	await expect(left).toHaveText(/18\sleft/);
	const asked: string[] = [];
	for (let at = 17; at >= 0; at--) {
		asked.push(
			...(await judge.locator(".cp-two section > div").allInnerTexts()),
		);
		await page.keyboard.press("b");
		await expect(left).toHaveText(
			at ? new RegExp(`${at}\\sleft`) : "all picked: finish to see the result",
		);
	}
	// a pair they had opened is not asked
	expect(asked.filter((text) => seen.includes(text))).toEqual([]);
	// the last one picked, the next Tab is the end
	await page.keyboard.press("Tab");
	await expect(
		judge.getByRole("button", { name: "finish, show the versions" }),
	).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(rowOf(page, 9)).toContainText("3 + human");
	// beside the judges, never in their share
	await expect(opened.getByTestId("calibration-found")).toContainText(
		"your correction: 18 pairs",
	);
	// every pair was lost or won by the judges, and "b" was their answer to each: they differ on some
	await opened.getByRole("button", { name: /you differ/ }).click();
	// the judges' pick and theirs beside each other, in sight
	await expect(opened.getByTestId("calibration-pick").first()).toContainText(
		"your pick: ",
	);
	await expect(opened.getByTestId("verdict")).toContainText(/\d+ W/);
	await expect(
		opened.getByRole("button", { name: "correct the judges" }),
	).toHaveCount(0);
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
	// the one that waits stands over all, unfolded; its card leads to it
	const lines = page.getByTestId("rubric-line");
	await expect(lines).toHaveCount(3);
	const proposed = lines.nth(0);
	await expect(proposed).toContainText("human needed");
	await expect(proposed.getByTestId("rubric-change")).toContainText(
		"proposed by agent: two plans in ten lead up the hill",
	);
	await expect(proposed).toContainText("Until then rubric 2 holds.");
	await expect(
		proposed.getByRole("row").filter({ hasText: "added" }),
	).toContainText("is every climb said?");
	await expect(
		proposed.getByRole("row").filter({ hasText: "dropped" }),
	).toContainText("with luggage too?");
	await page.getByTestId("rubric-waits").getByRole("button").click();
	await expect(proposed).toBeInViewport();
	// nothing was compared under the one in force yet: its line stands over those of the one before
	const inForce = lines.nth(1);
	await expect(inForce.getByTestId("rubric-change")).toHaveCount(0);
	await page.getByTestId("rubric-button").click();
	await expect(inForce.getByTestId("rubric-change")).toContainText(
		"changed by human: nobody travels without a suitcase",
	);
	const reworded = inForce.getByRole("row").filter({ hasText: "reworded" });
	await expect(reworded).toContainText("can be followed?");
	await expect(reworded).toContainText("with luggage too?");
	// first only what changed
	await expect(inForce).not.toContainText("dates kept?");
	await inForce.getByRole("button", { name: /all criteria/ }).click();
	await expect(inForce).toContainText("dates kept?");
	await rowOf(page, 4).click({ position: { x: 300, y: 8 } });
	// another rubric holds now than the one its grades were given by
	await expect(
		page.getByTestId("opened-comparison").getByTestId("verdict"),
	).toContainText("under rubric 1");
	// beside it there is room for two cards: those that wait for the human
	await expect(page.getByTestId("human-decision")).toBeInViewport({ ratio: 1 });
	await expect(page.getByTestId("rubric-waits")).toBeInViewport({ ratio: 1 });
	await expect(page.getByTestId("baseline")).toBeHidden();
	// beside an opened comparison a line folds and unfolds in its place, and nothing is wider than the list
	const button = inForce.getByRole("button", { name: /^rubric 2/ });
	await button.scrollIntoViewIfNeeded();
	const top = await topOf(button);
	await button.press("Enter");
	await expect(inForce.getByTestId("rubric-change")).toHaveCount(0);
	expect(await topOf(button)).toBe(top);
	await button.press("Enter");
	await expect(inForce.getByTestId("rubric-change")).toBeVisible();
	expect(await topOf(button)).toBe(top);
	expect(
		await page
			.locator(".cp-rows")
			.evaluate((list) => list.scrollWidth - list.clientWidth),
	).toBe(0);
});

test("a call leads from its pair to its version, where it is marked and says which comparisons read it, and back", async ({
	page,
}) => {
	await openAt(page, "compare:9");
	const pressed = page.locator(".cp-two section").first().locator(".press");
	const call = await pressed.innerText();
	expect(call).toMatch(/^call \d+$/);
	const lab = await page
		// its lab is said on its case's line
		.locator(".cp-case:has(.cp-pair.open) .cp-case-row span small")
		.first()
		.innerText();
	await pressed.click();
	const marked = page.locator(".reply.named");
	await expect(marked).toBeInViewport();
	// its case goes by one name in both
	await expect(page.locator(".callsec.open .cs-name")).toHaveText(
		new RegExp(`^${lab.split("_")[0]} ${lab}`, "i"),
	);
	await expect(marked).toContainText(call);
	await expect(marked.getByTestId("read-by")).toContainText("compare:9");
	// the address is that reply's: a reload opens on it
	expect(decodeURIComponent(new URL(page.url()).hash)).toMatch(
		/^#exp:\d+\/v:[^/]+\/r:\d+\/t:\d+$/,
	);
	await page.reload();
	await expect(marked).toBeInViewport();
	await expect(marked).toContainText(call);
	await marked.getByRole("link", { name: "compare:9" }).click();
	await expect(page.getByTestId("opened-comparison")).toBeVisible();
	// on the pair that read it
	const open = page.locator(".cp-pair.open");
	await expect(open).toBeInViewport();
	await expect(open).toContainText(call);
	await page.reload();
	await expect(open).toContainText(call);
	await page.goBack();
	await expect(marked).toBeVisible();
	// the version by its number, each case under the day it was sent
	await expect(page.locator(".insp-head .cp-v")).toHaveText(/^v\d+ /);
	// what it was compared with, a press each
	const compared = page.getByTestId("compared");
	await expect(compared).toContainText(/^compared/);
	await compared.getByRole("button").first().click();
	await expect(page.getByTestId("opened-comparison")).toBeVisible();
});

test("what was graded changed between two comparisons: a line says so and why, and the keep before it stands under the older", async ({
	page,
}) => {
	await openAt(page, "exp:3");
	// under the comparisons it judged, and the first under all
	await expect(page.getByTestId("rubric-line")).toHaveCount(2);
	const line = page.getByTestId("rubric-line").first();
	await expect(line).toContainText("rubric 2");
	await expect(line).toContainText("reworded: dates kept");
	await line.getByRole("button").click();
	await expect(line).toContainText("an hour lost is a train missed");
	await expect(line).toContainText("dates and hours kept?");
	await line.getByRole("button", { name: /rubric 2/ }).click();
	await expect(line).not.toContainText("an hour lost is a train missed");
	await expect(page.getByTestId("baseline")).toContainText("under rubric 1");
	await page.getByRole("button", { name: /^Versions/ }).click();
	const steps = page.locator(".versions .c-step");
	await expect(steps.nth(0)).not.toContainText("rubric");
	await expect(steps.nth(1)).toContainText("vs original, rubric 1", {
		useInnerText: true,
	});
	await page.getByRole("button", { name: /^Comparisons/ }).click();
	await page.getByTestId("comparison-row").last().click();
	await expect(page.getByTestId("verdict")).toContainText("under rubric 1");
});

test("the arrows go through the panel: its pairs, in a version its cases; j and k through the list", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	// pressed in the list: the arrows are the panel's at once
	await rowOf(page, 4).click({ position: { x: 300, y: 8 } });
	const place = page.getByTestId("pane-at");
	await expect(place).toHaveText("1 of 24");
	const head = page.locator(".cp-pair.open .cp-row");
	const name = () => head.innerText();
	const first = await name();
	await page.keyboard.press("ArrowDown");
	await expect(place).toHaveText("2 of 24");
	await expect(page.locator(".cp-pair.open")).toHaveCount(1);
	const second = await name();
	expect(second).not.toBe(first);
	const top = await topOf(head);
	await page.keyboard.press("ArrowDown");
	await expect(place).toHaveText("3 of 24");
	expect(await topOf(head)).toBe(top);
	await page.keyboard.press("ArrowUp");
	await page.getByRole("button", { name: "previous pair" }).click();
	expect(await name()).toBe(first);
	await expect(
		page.getByRole("button", { name: "previous pair" }),
	).toBeDisabled();
	await page.keyboard.press("ArrowUp");
	await expect(place).toHaveText("1 of 24");
	expect(await addressOf(page)).toBe("compare:4");
	// past the last lost one, the first won one: what is listed is gone through whole
	for (let pressed = 1; pressed < 12; pressed++)
		await page.keyboard.press("ArrowDown");
	await expect(place).toHaveText("12 of 24");
	await expect(head).toContainText("lost");
	await page.keyboard.press("ArrowDown");
	await expect(place).toHaveText("13 of 24");
	await expect(head).toContainText("won");
	for (let pressed = 13; pressed > 1; pressed--)
		await page.keyboard.press("ArrowUp");
	await expect(place).toHaveText("1 of 24");
	// the keys that scroll are the panel's, its title stays
	const side = page.getByTestId("inspector");
	const scrolled = () => side.evaluate((each) => each.scrollTop);
	await page.keyboard.press("Home");
	expect(await scrolled()).toBe(0);
	await page.keyboard.press("PageDown");
	expect(await scrolled()).toBeGreaterThan(100);
	await expect(place).toBeInViewport();
	await expect(page.getByTestId("key-hints")).toContainText("in the panel");
	await expect(page.locator(".in-pane")).toBeVisible();
	await expect(page.locator(".in-list")).toBeHidden();
	// the list
	await page.keyboard.press("j");
	await expect.poll(() => addressOf(page)).toBe("compare:3");
	await page.keyboard.press("k");
	await expect.poll(() => addressOf(page)).toBe("compare:4");
	// typed in a field, and on the line between the two, they are not the panel's
	await page.getByPlaceholder("Find in samples").focus();
	await page.keyboard.press("ArrowUp");
	await page.getByTestId("side-line").focus();
	await page.keyboard.press("ArrowDown");
	await expect(place).toHaveText("1 of 24");
	// a version: its cases
	await page.locator(".insp-head .cp-v").first().click();
	await expect(place).toHaveText(/of 8$/);
	await page.keyboard.press("ArrowDown");
	await expect(page.locator(".callsec.open")).toHaveCount(1);
	const opened = page.locator(".callsec.open .cs-name");
	const was = await opened.innerText();
	await page.keyboard.press("ArrowDown");
	await expect(opened).not.toHaveText(was);
	await expect(page.locator(".callsec.open")).toHaveCount(1);
	await expect(page.locator(".callsec.open .cs-head")).toBeInViewport();
	// closed, the arrows are the list's
	await page.keyboard.press("Escape");
	await expect(place).toBeHidden();
	await expect(page.locator(".in-list")).toBeVisible();
	const focused = () =>
		page.evaluate(() => document.activeElement?.getAttribute("data-open-key"));
	const on = await focused();
	await page.keyboard.press("ArrowDown");
	expect(await focused()).not.toBe(on);
});

test("a case a line, its pairs under it: a press folds it, and the arrows open it again", async ({
	page,
}) => {
	await openAt(page, "compare:4");
	const cases = page.getByTestId("compared-case");
	const pairs = page.getByTestId("compared-pair");
	await expect(pairs.first()).toBeVisible();
	const caseCount = await cases.count();
	expect(caseCount).toBeGreaterThan(1);
	expect(caseCount).toBeLessThan(await pairs.count());
	await expect(cases.first().locator(".cp-case-row")).toContainText(
		/\d W · \d L · \d T/,
	);
	// the worse first, and the pair opened is in it
	await expect(cases.first().locator(".cp-case-row em")).toHaveText("lost");
	await expect(cases.first().locator(".cp-pair.open")).toHaveCount(1);
	const inFirst = await cases.first().getByTestId("compared-pair").count();
	const second = cases.nth(1);
	await second.locator(".cp-case-row").click();
	await expect(second.getByTestId("compared-pair")).toHaveCount(0);
	await expect(second.locator(".cp-case-row")).toHaveAttribute(
		"aria-expanded",
		"false",
	);
	await cases.first().locator(".cp-pair.open .cp-row button").focus();
	for (let pressed = 0; pressed < inFirst; pressed++)
		await page.keyboard.press("ArrowDown");
	await expect(second.locator(".cp-pair.open")).toHaveCount(1);
	await expect(second.locator(".cp-case-row")).toHaveAttribute(
		"aria-expanded",
		"true",
	);
});

test("the line between list and pane rests where it is let go, also after a reload; past the list's least the pane takes all", async ({
	page,
}) => {
	await openAt(page, "compare:4");
	const line = page.getByTestId("side-line");
	const at = async () => Math.round((await line.boundingBox())?.x ?? 0);
	const began = await at();
	const dragTo = async (x: number) => {
		await page.mouse.move((await at()) + 5, 400);
		await page.mouse.down();
		await page.mouse.move(x - 40, 400);
		await page.mouse.move(x, 400);
		const held = await at();
		await page.mouse.up();
		return held;
	};
	const row = rowOf(page, 4);
	const top = await topOf(row);
	const held = await dragTo(began + 137);
	expect(Math.abs((await at()) - held)).toBeLessThanOrEqual(1);
	expect(Math.abs(held - (began + 132))).toBeLessThanOrEqual(6);
	expect(await topOf(row)).toBe(top);
	await page.reload();
	await expect(line).toBeVisible();
	expect(Math.abs((await at()) - held)).toBeLessThanOrEqual(1);
	await line.focus();
	await page.keyboard.press("ArrowLeft");
	expect(await at()).toBeLessThan(held);
	await dragTo(250);
	await expect(page.locator(".split.full")).toBeVisible();
	await line.focus();
	await page.keyboard.press("ArrowRight");
	await expect(row).toBeVisible();
	await line.dblclick();
	expect(Math.abs((await at()) - began)).toBeLessThanOrEqual(1);
});

test("the menu folds to its icons by a press or its key, and stays so after a reload", async ({
	page,
}) => {
	await openAt(page, "exp:2");
	const rail = page.locator(".rail");
	const width = async () => Math.round((await rail.boundingBox())?.width ?? 0);
	expect(await width()).toBe(208);
	await page.getByRole("button", { name: "the menu at the left" }).click();
	expect(await width()).toBe(48);
	await page.reload();
	await expect(page.getByTestId("baseline")).toBeVisible();
	expect(await width()).toBe(48);
	// what must not be missed is still there: recording, what waits for the human, the theme
	await expect(page.getByTestId("experiments-entry")).toHaveAttribute(
		"title",
		/human needed/,
	);
	await expect(page.locator(".rail-flag.waiting")).toBeVisible();
	await expect(page.getByTestId("theme-toggle")).toBeVisible();
	await page.keyboard.press("m");
	expect(await width()).toBe(208);
});

test("in a low window the chart folds to its line, so that rows stay in sight", async ({
	page,
}) => {
	await page.setViewportSize({ width: 1440, height: 560 });
	await openAt(page, "exp:2");
	await expect(page.locator(".cp-frame")).toBeHidden();
	await expect(page.getByTestId("comparison-row").nth(5)).toBeInViewport({
		ratio: 1,
	});
	await page.getByRole("button", { name: /^chart/ }).click();
	await expect(page.locator(".cp-frame")).toBeVisible();
});

test("with no run to show, the page opens on the experiment that needs the human; its card opens the comparison, the baseline's name its version", async ({
	page,
}) => {
	await page.goto(base);
	await expect.poll(() => addressOf(page)).toBe("exp:2");
	await page.getByTestId("baseline").locator(".cp-v").click();
	await expect(page.getByTestId("baseline-view")).toBeVisible();
	// the decision's card is one target, whatever is pressed in it
	await page
		.getByTestId("human-decision")
		.getByText("What is closed said first")
		.click();
	await expect(page.getByTestId("opened-comparison")).toBeVisible();
});

test("a comparison that comes while another is open moves no row under the human's eyes", async ({
	page,
}) => {
	await openAt(page, "compare:9");
	const row = rowOf(page, 9);
	const count = await page.getByTestId("comparison-row").count();
	const top = await topOf(row);
	gbench("compare", "v4", "v5");
	await expect(page.getByTestId("comparison-row")).toHaveCount(count + 1);
	expect(await topOf(row)).toBe(top);
});
